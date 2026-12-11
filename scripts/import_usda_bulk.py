#!/usr/bin/env python3
"""Importador masivo reanudable para USDA FoodData Central (Foundation, SR Legacy, FNDDS y Branded).

Soporta:
  1. --mode bulk-json: descarga o lee archivos JSON/ZIP oficiales de USDA FDC en streaming
     (https://fdc.nal.usda.gov/download-datasets) sin cargar GB en memoria.
  2. --mode api: paginación exhaustiva contra https://api.nal.usda.gov/fdc/v1/foods/list
     con reintentos, control de límites de API, lotes y reanudación desde checkpoint.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path
from typing import Any, Iterator

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from nutremio_catalog_core import (
    LocalCheckpointDB,
    api_page_checkpoint,
    assess_quality,
    classify_food,
    extract_usda_nutrition,
    normalize_ascii,
    supabase_upsert_foods,
    translate_food_name,
)

USDA_LIST_URL = "https://api.nal.usda.gov/fdc/v1/foods/list"

DATASET_CONFIG = {
    "foundation": {
        "dataType": "Foundation",
        "sourceLabel": "USDA FoodData Central (Foundation Foods)",
        "bulkPageUrl": "https://fdc.nal.usda.gov/download-datasets",
    },
    "sr_legacy": {
        "dataType": "SR Legacy",
        "sourceLabel": "USDA FoodData Central (SR Legacy)",
        "bulkPageUrl": "https://fdc.nal.usda.gov/download-datasets",
    },
    "fndds": {
        "dataType": "Survey (FNDDS)",
        "sourceLabel": "USDA FoodData Central (FNDDS)",
        "bulkPageUrl": "https://fdc.nal.usda.gov/download-datasets",
    },
    "branded": {
        "dataType": "Branded",
        "sourceLabel": "USDA FoodData Central (Branded Foods)",
        "bulkPageUrl": "https://fdc.nal.usda.gov/download-datasets",
    },
}


def stream_usda_json_array(text_stream: io.TextIOBase) -> Iterator[dict[str, Any]]:
    """Lee por streaming un arreglo JSON grande de USDA (raíz `[...]` o `{"*Foods": [...]}`)."""
    decoder = json.JSONDecoder()
    buf = ""
    in_array = False
    eof = False

    while not eof or buf.strip():
        while len(buf) < 65536 and not eof:
            chunk = text_stream.read(65536)
            if not chunk:
                eof = True
                break
            buf += chunk

        if not in_array:
            idx_bracket = buf.find("[")
            if idx_bracket == -1:
                if eof:
                    return
                buf = buf[-32:]
                continue
            buf = buf[idx_bracket + 1:]
            in_array = True

        buf = buf.lstrip(" \t\r\n,")
        if not buf:
            if eof:
                return
            continue
        if buf[0] == "]":
            return

        while True:
            try:
                obj, end = decoder.raw_decode(buf)
                if isinstance(obj, dict):
                    yield obj
                buf = buf[end:]
                break
            except json.JSONDecodeError:
                if eof:
                    return
                more = text_stream.read(65536)
                if not more:
                    eof = True
                else:
                    buf += more


def iter_usda_bulk_file(path: Path) -> Iterator[dict[str, Any]]:
    if path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path, "r") as zf:
            json_names = [n for n in zf.namelist() if n.lower().endswith(".json")]
            if not json_names:
                raise ValueError(f"El archivo ZIP {path} no contiene archivos .json")
            with zf.open(json_names[0], "r") as raw_bin:
                with io.TextIOWrapper(raw_bin, encoding="utf-8", errors="replace") as txt:
                    yield from stream_usda_json_array(txt)
    elif path.suffix.lower() == ".jsonl":
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    yield json.loads(line)
    else:
        with path.open("r", encoding="utf-8") as fh:
            yield from stream_usda_json_array(fh)


def fetch_usda_list_page(
    api_key: str,
    data_type: str,
    page_number: int,
    page_size: int,
    max_retries: int = 5,
) -> list[dict[str, Any]]:
    url = f"{USDA_LIST_URL}?api_key={urllib.parse.quote(api_key)}"
    body = json.dumps({
        "dataType": [data_type],
        "pageSize": page_size,
        "pageNumber": page_number,
        "sortBy": "fdcId",
        "sortOrder": "asc",
    }).encode("utf-8")

    for attempt in range(max_retries + 1):
        req = urllib.request.Request(
            url,
            data=body,
            headers={"Content-Type": "application/json", "User-Agent": "NutremioCatalogImporter/1.0"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data if isinstance(data, list) else data.get("foods", [])
        except urllib.error.HTTPError as err:
            if err.code in (429, 500, 502, 503, 504) and attempt < max_retries:
                retry_after = err.headers.get("Retry-After")
                wait = int(retry_after) if retry_after and retry_after.isdigit() else min(2 ** attempt * 2, 45)
                time.sleep(wait)
                continue
            detail = err.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"USDA API HTTP {err.code} (página {page_number}): {detail}") from err
        except urllib.error.URLError as err:
            if attempt < max_retries:
                time.sleep(min(2 ** attempt * 2, 30))
                continue
            raise RuntimeError(f"Error de red consultando USDA: {err}") from err
    return []


def normalize_usda_portions(food: dict[str, Any]) -> list[dict[str, Any]]:
    portions: list[dict[str, Any]] = []
    for p in food.get("foodPortions") or []:
        if not isinstance(p, dict):
            continue
        gw = p.get("gramWeight")
        if isinstance(gw, (int, float)) and gw > 0:
            amount = p.get("amount") or 1
            mu = p.get("measureUnit") if isinstance(p.get("measureUnit"), dict) else {}
            unit = mu.get("name") or "porción"
            mod = f" {p['modifier']}" if p.get("modifier") else ""
            portions.append({"label": f"{amount} {unit}{mod} ({gw} g)", "grams": round(float(gw), 2)})
            if len(portions) >= 15:
                break
    if not portions:
        ss = food.get("servingSize")
        ssu = str(food.get("servingSizeUnit") or "").lower()
        if isinstance(ss, (int, float)) and ss > 0 and ssu == "g":
            portions.append({"label": f"1 porción ({ss} g)", "grams": round(float(ss), 2)})
    return portions


def map_usda_record(food: dict[str, Any], dataset_slug: str) -> tuple[dict[str, Any] | None, str | None]:
    fdc_id = food.get("fdcId")
    if not isinstance(fdc_id, int):
        try:
            fdc_id = int(fdc_id)
        except (TypeError, ValueError):
            return (None, "invalid_fdc_id")

    desc = str(food.get("description") or "").strip()
    if not desc:
        return (None, "empty_description")

    dt = str(food.get("dataType") or DATASET_CONFIG.get(dataset_slug, {}).get("dataType") or "SR Legacy")
    brand = str(food.get("brandName") or food.get("brandOwner") or "").strip() or None
    is_branded = dt.lower() == "branded" or brand is not None
    raw_cat_obj = food.get("foodCategory") or food.get("wweiaFoodCategory")
    raw_cat = raw_cat_obj.get("description", "") if isinstance(raw_cat_obj, dict) else str(raw_cat_obj or "")

    category, subcategory, food_type, is_recipe, discard_reason = classify_food(
        description=desc,
        raw_category=raw_cat,
        is_branded=is_branded,
    )
    if discard_reason:
        return (None, discard_reason)
    if is_recipe:
        return (None, "recipe_excluded")

    macros, micros = extract_usda_nutrition(food.get("foodNutrients") or [])
    valid, q_discard, comp_score, comp_level, q_score, q_flags = assess_quality(macros, micros, dataset_slug)
    if not valid:
        return (None, q_discard)

    name_es, prep_state, prep_label, orig_lang, trans_status = translate_food_name(
        original_name=desc,
        category=category,
        brand_name=brand,
        is_branded=is_branded,
        lang_hint="en",
    )

    barcode_raw = str(food.get("gtinUpc") or "").strip()
    barcode = "".join(ch for ch in barcode_raw if ch.isdigit()) or None
    source_label = DATASET_CONFIG.get(dataset_slug, {}).get("sourceLabel") or f"USDA FoodData Central ({dt})"

    search_text = normalize_ascii(
        " ".join(
            p for p in [name_es, desc, category, subcategory, prep_label, brand or "", barcode or ""] if p
        )
    )

    row = {
        "id": f"usda-{fdc_id}",
        "canonical_key": f"usda-fdc-{fdc_id}",
        "name": name_es,
        "name_es": name_es,
        "original_name": desc,
        "original_language": orig_lang,
        "food_type": food_type,
        "popularity_score": round(q_score / 10),
        "is_recipe": False,
        "category": category,
        "subcategory": subcategory,
        "variety": "Estándar",
        "preparation_state": prep_state,
        "preparation_label": prep_label,
        "brand_name": brand,
        "is_branded": is_branded,
        "synonyms": [],
        "regional_names": [],
        "source": source_label,
        "source_id": str(fdc_id),
        "fdc_id": fdc_id,
        "barcode": barcode,
        "dataset": dataset_slug,
        "source_description": desc,
        "reference_unit": "g",
        "reference_amount": 100,
        "calories": macros["calories"],
        "protein": macros["protein"],
        "carbohydrates": macros["carbohydrates"],
        "fat": macros["fat"],
        "saturated_fat": macros["saturatedFat"],
        "monounsaturated_fat": macros["monounsaturatedFat"],
        "polyunsaturated_fat": macros["polyunsaturatedFat"],
        "fiber": macros["fiber"],
        "sugars": macros["sugars"],
        "cholesterol": macros["cholesterol"],
        "salt": macros["salt"],
        "micronutrients": micros,
        "portions": normalize_usda_portions(food),
        "notes": f"Importado de USDA ({dt}). Completitud: {comp_level} ({comp_score}/100).",
        "completeness_score": comp_score,
        "completeness_level": comp_level,
        "quality_score": q_score,
        "quality_flags": q_flags,
        "translation_status": trans_status,
        "review_status": "pending_review" if trans_status == "untranslated" or subcategory == "sin_clasificar" else "approved",
        "search_text": search_text,
        "external_refs": [
            {"source": source_label, "sourceId": str(fdc_id), "dataset": dataset_slug, "fdcId": fdc_id, "barcode": barcode}
        ],
    }
    return (row, None)


def run_usda_import(
    dataset: str,
    mode: str,
    input_path: Path | None,
    checkpoint_db: LocalCheckpointDB,
    batch_size: int = 200,
    max_items: int | None = None,
    resume: bool = True,
    dry_run: bool = False,
    output_jsonl: Path | None = None,
    discarded_log: Path | None = None,
    rate_limit_delay: float = 0.25,
) -> dict[str, Any]:
    supabase_url = os.environ.get("SUPABASE_URL", "")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    usda_key = os.environ.get("USDA_API_KEY", "")

    if not dry_run and (not supabase_url or not service_key):
        raise RuntimeError("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY para escribir en Supabase.")
    if mode == "api" and not usda_key:
        raise RuntimeError("Falta USDA_API_KEY para el modo API.")

    if not dry_run:
        existing_cnt = checkpoint_db.conn.execute("SELECT count(*) FROM seen_foods").fetchone()[0]
        if existing_cnt == 0:
            from nutremio_catalog_core import supabase_sync_existing_keys
            supabase_sync_existing_keys(supabase_url, service_key, checkpoint_db)

    partition_key = f"{mode}:{input_path.name if input_path else 'api'}"
    cursor_pos, completed = checkpoint_db.get_cursor("usda", dataset, partition_key)
    if resume and completed and max_items is None:
        return {
            "dataset": dataset,
            "status": "already_completed",
            "processed": 0,
            "imported": 0,
            "duplicates": 0,
            "discarded": 0,
            "errors": 0,
            "by_category": {},
            "by_translation_status": {},
        }

    start_pos = cursor_pos if resume else 0
    stats = {
        "dataset": dataset,
        "mode": mode,
        "processed": 0,
        "imported": 0,
        "duplicates": 0,
        "discarded": 0,
        "errors": 0,
        "pages_completed": 0,
        "exhausted": False,
        "by_category": Counter(),
        "by_translation_status": Counter(),
        "discard_reasons": Counter(),
    }

    batch: list[dict[str, Any]] = []
    out_fh = output_jsonl.open("a", encoding="utf-8") if output_jsonl else None
    disc_fh = discarded_log.open("a", encoding="utf-8") if discarded_log else None

    def flush_batch(pos_marker: int, done: bool) -> None:
        nonlocal batch
        if batch:
            if out_fh:
                for row in batch:
                    out_fh.write(json.dumps(row, ensure_ascii=False) + "\n")
                out_fh.flush()
            if not dry_run:
                try:
                    supabase_upsert_foods(supabase_url, service_key, batch)
                except Exception:
                    # El RPC puede haber insertado parte del lote; el reintento es idempotente.
                    # Quitamos las claves locales para no saltarnos filas que Supabase rechazó.
                    for failed_row in batch:
                        checkpoint_db.conn.execute(
                            "DELETE FROM seen_foods WHERE id = ?", (failed_row["id"],)
                        )
                    checkpoint_db.conn.commit()
                    raise
            stats["imported"] += len(batch)
            batch = []
        checkpoint_db.save_checkpoint(
            "usda", dataset, partition_key, pos_marker, done,
            stats["processed"], stats["imported"], stats["duplicates"], stats["discarded"],
        )

    try:
        if mode == "bulk-json":
            if not input_path or not input_path.exists():
                raise FileNotFoundError(f"No se encontró el archivo USDA: {input_path}")
            for idx, food in enumerate(iter_usda_bulk_file(input_path)):
                if idx < start_pos:
                    continue
                if max_items is not None and stats["processed"] >= max_items:
                    break
                stats["processed"] += 1
                try:
                    row, reason = map_usda_record(food, dataset)
                except Exception as exc:
                    stats["errors"] += 1
                    if disc_fh:
                        disc_fh.write(json.dumps({"source": "usda", "dataset": dataset, "error": str(exc)}, ensure_ascii=False) + "\n")
                    continue
                if reason or not row:
                    stats["discarded"] += 1
                    stats["discard_reasons"][reason or "unknown"] += 1
                    if disc_fh:
                        disc_fh.write(json.dumps({"source": "usda", "dataset": dataset, "source_id": food.get("fdcId"), "name": food.get("description"), "reason": reason}, ensure_ascii=False) + "\n")
                    continue
                if not checkpoint_db.check_and_register(row):
                    stats["duplicates"] += 1
                    continue
                stats["by_category"][row["category"]] += 1
                stats["by_translation_status"][row["translation_status"]] += 1
                batch.append(row)
                if len(batch) >= batch_size:
                    flush_batch(idx + 1, False)
            stats["exhausted"] = max_items is None or stats["processed"] < max_items
            flush_batch(start_pos + stats["processed"], stats["exhausted"])

        else:  # mode == "api"
            page = start_pos + 1 if start_pos > 0 else 1
            data_type = DATASET_CONFIG[dataset]["dataType"]
            api_page_size = min(batch_size, 200)
            while True:
                if max_items is not None and stats["processed"] >= max_items:
                    break
                foods = fetch_usda_list_page(usda_key, data_type, page, api_page_size)
                if not foods:
                    stats["exhausted"] = True
                    flush_batch(page - 1, True)
                    break
                stats["pages_completed"] += 1
                processed_this_page = 0
                for food in foods:
                    if max_items is not None and stats["processed"] >= max_items:
                        break
                    stats["processed"] += 1
                    processed_this_page += 1
                    try:
                        row, reason = map_usda_record(food, dataset)
                    except Exception as exc:
                        stats["errors"] += 1
                        if disc_fh:
                            disc_fh.write(json.dumps({"source": "usda", "dataset": dataset, "error": str(exc)}, ensure_ascii=False) + "\n")
                        continue
                    if reason or not row:
                        stats["discarded"] += 1
                        stats["discard_reasons"][reason or "unknown"] += 1
                        if disc_fh:
                            disc_fh.write(json.dumps({"source": "usda", "dataset": dataset, "source_id": food.get("fdcId"), "name": food.get("description"), "reason": reason}, ensure_ascii=False) + "\n")
                        continue
                    if not checkpoint_db.check_and_register(row):
                        stats["duplicates"] += 1
                        continue
                    stats["by_category"][row["category"]] += 1
                    stats["by_translation_status"][row["translation_status"]] += 1
                    batch.append(row)
                cursor_page, is_last, page_complete = api_page_checkpoint(
                    page, len(foods), processed_this_page,
                    len(foods) < api_page_size,
                )
                flush_batch(cursor_page, is_last)
                if not page_complete:
                    # Se reanuda esta misma página; las filas ya vistas se filtran por checkpoint.
                    break
                if is_last:
                    stats["exhausted"] = True
                    break
                page += 1
                if rate_limit_delay > 0:
                    time.sleep(rate_limit_delay)
    finally:
        if out_fh:
            out_fh.close()
        if disc_fh:
            disc_fh.close()

    return {
        "dataset": dataset,
        "mode": mode,
        "processed": stats["processed"],
        "imported": stats["imported"],
        "duplicates": stats["duplicates"],
        "discarded": stats["discarded"],
        "errors": stats["errors"],
        "pages_completed": stats["pages_completed"],
        "exhausted": stats["exhausted"],
        "by_category": dict(stats["by_category"]),
        "by_translation_status": dict(stats["by_translation_status"]),
        "discard_reasons": dict(stats["discard_reasons"]),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Importador masivo USDA FoodData Central para Nutremio.")
    parser.add_argument("--dataset", choices=["foundation", "sr_legacy", "fndds", "branded", "all"], default="sr_legacy")
    parser.add_argument("--mode", choices=["api", "bulk-json"], default="api")
    parser.add_argument("--input", type=Path, help="Ruta a archivo ZIP/JSON/JSONL de USDA para modo bulk-json.")
    parser.add_argument("--batch-size", type=int, default=200)
    parser.add_argument("--max-items", type=int, default=None)
    parser.add_argument("--no-resume", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--checkpoint-db", type=Path, default=Path(".cache/nutremio_import_state.sqlite"))
    parser.add_argument("--output-jsonl", type=Path, default=None)
    parser.add_argument("--discarded-log", type=Path, default=Path(".cache/usda_discarded.jsonl"))
    args = parser.parse_args()

    db = LocalCheckpointDB(args.checkpoint_db)
    datasets = list(DATASET_CONFIG.keys()) if args.dataset == "all" else [args.dataset]
    results = []
    try:
        for ds in datasets:
            res = run_usda_import(
                dataset=ds,
                mode=args.mode,
                input_path=args.input,
                checkpoint_db=db,
                batch_size=args.batch_size,
                max_items=args.max_items,
                resume=not args.no_resume,
                dry_run=args.dry_run,
                output_jsonl=args.output_jsonl,
                discarded_log=args.discarded_log,
            )
            results.append(res)
    finally:
        db.close()

    print(json.dumps({"results": results}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
