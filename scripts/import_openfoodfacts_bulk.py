#!/usr/bin/env python3
"""Importador masivo reanudable para Open Food Facts (productos comerciales, marcas, bebidas).

Soporta:
  1. --mode bulk-jsonl: streaming línea a línea de openfoodfacts-products.jsonl.gz
     (https://static.openfoodfacts.org/data/openfoodfacts-products.jsonl.gz)
     con checkpoint por número de línea y uso mínimo de RAM.
  2. --mode api: paginación exhaustiva contra https://world.openfoodfacts.org/api/v2/search
     con control estricto de límites de tasa, reintentos y reanudación.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from nutremio_catalog_core import (
    LocalCheckpointDB,
    api_page_checkpoint,
    assess_quality,
    classify_food,
    extract_off_nutrition,
    normalize_ascii,
    supabase_upsert_foods,
    translate_food_name,
)

OFF_SEARCH_URL = "https://world.openfoodfacts.org/api/v2/search"
OFF_FIELDS = (
    "code,product_name,product_name_es,generic_name,generic_name_es,"
    "brands,categories,categories_tags,lang,serving_quantity,nutriments"
)


def fetch_off_page(
    page: int,
    page_size: int,
    category_tag: str | None = None,
    countries_tag: str | None = None,
    max_retries: int = 5,
) -> tuple[list[dict[str, Any]], int | None]:
    params: dict[str, str] = {
        "page": str(page),
        "page_size": str(page_size),
        "sort_by": "unique_scans_n",
        "fields": OFF_FIELDS,
    }
    if category_tag:
        params["categories_tags"] = category_tag
    if countries_tag:
        # El endpoint v2 documenta countries_tags_en; pipe significa OR.
        country_values = [part.strip() for part in re.split(r"[|,]", countries_tag) if part.strip()]
        params["countries_tags_en"] = "|".join(country_values)

    url = f"{OFF_SEARCH_URL}?{urllib.parse.urlencode(params)}"
    for attempt in range(max_retries + 1):
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "NutremioCatalogImporter/1.0 (https://nutremio.app)",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return (data.get("products") or [], data.get("count"))
        except urllib.error.HTTPError as err:
            if err.code in (429, 500, 502, 503, 504) and attempt < max_retries:
                time.sleep(min(2 ** attempt * 2, 45))
                continue
            detail = err.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Open Food Facts HTTP {err.code} (página {page}): {detail}") from err
        except urllib.error.URLError as err:
            if attempt < max_retries:
                time.sleep(min(2 ** attempt * 2, 30))
                continue
            raise RuntimeError(f"Error de red Open Food Facts: {err}") from err
    return ([], None)


def product_matches_countries(product: dict[str, Any], countries_tag: str | None) -> bool:
    """Filtra el dump global por cualquier mercado solicitado; sin filtro acepta todos."""
    if not countries_tag:
        return True
    allowed = {
        part.strip().lower().split(":")[-1].replace(" ", "-")
        for part in re.split(r"[|,]", countries_tag) if part.strip()
    }
    raw_tags = product.get("countries_tags") or product.get("countries_tags_en") or []
    if isinstance(raw_tags, str):
        raw_tags = re.split(r"[|,]", raw_tags)
    product_countries = {
        str(tag).strip().lower().split(":")[-1].replace(" ", "-")
        for tag in raw_tags if tag
    }
    return bool(allowed.intersection(product_countries))


def map_off_product(product: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
    barcode_raw = str(product.get("code") or "").strip()
    barcode = "".join(ch for ch in barcode_raw if ch.isalnum())
    if not barcode:
        return (None, "missing_barcode")

    raw_es = str(product.get("product_name_es") or product.get("generic_name_es") or "").strip()
    raw_generic = str(product.get("product_name") or product.get("generic_name") or "").strip()
    raw_name = raw_es or raw_generic
    if not raw_name:
        return (None, "missing_name")

    brands_raw = str(product.get("brands") or "").strip()
    brand = brands_raw.split(",")[0].strip() if brands_raw else None
    is_branded = brand is not None
    raw_cat = str(product.get("categories") or "")
    cat_tags = product.get("categories_tags") if isinstance(product.get("categories_tags"), list) else []

    category, subcategory, food_type, is_recipe, discard_reason = classify_food(
        description=raw_name,
        raw_category=raw_cat,
        categories_tags=[str(t) for t in cat_tags],
        is_branded=is_branded,
    )
    if discard_reason:
        return (None, discard_reason)
    if is_recipe:
        return (None, "recipe_excluded")

    macros, micros = extract_off_nutrition(product.get("nutriments"))
    valid, q_discard, comp_score, comp_level, q_score, q_flags = assess_quality(macros, micros, "openfoodfacts")
    if not valid:
        return (None, q_discard)

    lang_hint = str(product.get("lang") or ("es" if raw_es else "und"))
    name_es, prep_state, prep_label, orig_lang, trans_status = translate_food_name(
        original_name=raw_name,
        category=category,
        brand_name=brand,
        is_branded=is_branded,
        lang_hint=lang_hint,
    )
    if trans_status == "verified" and orig_lang == "es":
        translation_method, translation_confidence = "source_es", 1.0
    elif trans_status == "verified" and raw_es:
        translation_method, translation_confidence = "openfoodfacts_es", 0.9
    elif trans_status == "translated":
        translation_method, translation_confidence = "glossary_v1", 0.85
    else:
        translation_method, translation_confidence = "needs_review", 0.3
    original_name = raw_generic if raw_es and lang_hint != "es" and raw_generic else raw_name

    portions: list[dict[str, Any]] = []
    sq = product.get("serving_quantity")
    try:
        sq_num = float(sq)
        if 0 < sq_num <= 2000:
            portions.append({"label": f"1 porción ({sq_num:g} g)", "grams": round(sq_num, 2)})
    except (TypeError, ValueError):
        pass

    search_text = normalize_ascii(
        " ".join(
            p for p in [name_es, raw_name, category, subcategory, prep_label, brand or "", barcode] if p
        )
    )

    row = {
        "id": f"off-{barcode}",
        "canonical_key": f"off-ean-{barcode}",
        "name": name_es,
        "name_es": name_es,
        "original_name": original_name,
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
        "source": "Open Food Facts",
        "source_id": barcode,
        "fdc_id": None,
        "barcode": barcode,
        "dataset": "openfoodfacts",
        "source_description": original_name,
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
        "portions": portions,
        "notes": f"Importado de Open Food Facts. Completitud: {comp_level} ({comp_score}/100).",
        "completeness_score": comp_score,
        "completeness_level": comp_level,
        "quality_score": q_score,
        "quality_flags": q_flags,
        "translation_status": trans_status,
        "translation_method": translation_method,
        "translation_confidence": translation_confidence,
        "review_status": "pending_review" if trans_status == "untranslated" or subcategory == "sin_clasificar" else "approved",
        "search_text": search_text,
        "external_refs": [
            {"source": "Open Food Facts", "sourceId": barcode, "dataset": "openfoodfacts", "barcode": barcode}
        ],
    }
    return (row, None)


def run_openfoodfacts_import(
    mode: str,
    input_path: Path | None,
    checkpoint_db: LocalCheckpointDB,
    category_tag: str | None = None,
    countries_tag: str | None = "spain|chile|mexico|argentina|colombia|peru",
    batch_size: int = 200,
    max_items: int | None = None,
    resume: bool = True,
    dry_run: bool = False,
    output_jsonl: Path | None = None,
    discarded_log: Path | None = None,
    rate_limit_delay: float = 0.7,
) -> dict[str, Any]:
    supabase_url = os.environ.get("SUPABASE_URL", "")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not dry_run and (not supabase_url or not service_key):
        raise RuntimeError("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY para escribir en Supabase.")

    if not dry_run:
        existing_cnt = checkpoint_db.conn.execute("SELECT count(*) FROM seen_foods").fetchone()[0]
        if existing_cnt == 0:
            from nutremio_catalog_core import supabase_sync_existing_keys
            supabase_sync_existing_keys(supabase_url, service_key, checkpoint_db)

    partition_key = f"{mode}:{countries_tag or 'global'}:{category_tag or 'all'}:{input_path.name if input_path else 'api'}"
    cursor_pos, completed = checkpoint_db.get_cursor("openfoodfacts", "openfoodfacts", partition_key)
    if resume and completed and max_items is None:
        return {
            "dataset": "openfoodfacts",
            "status": "already_completed",
            "processed": 0,
            "imported": 0,
            "duplicates": 0,
            "discarded": 0,
            "errors": 0,
        }

    start_pos = cursor_pos if resume else 0
    stats = {
        "dataset": "openfoodfacts",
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
            "openfoodfacts", "openfoodfacts", partition_key, pos_marker, done,
            stats["processed"], stats["imported"], stats["duplicates"], stats["discarded"],
        )

    try:
        if mode == "bulk-jsonl":
            if not input_path or not input_path.exists():
                raise FileNotFoundError(f"No se encontró el archivo Open Food Facts: {input_path}")
            opener = gzip.open if input_path.suffix.lower() == ".gz" else Path.open
            with opener(input_path, "rt", encoding="utf-8", errors="replace") as fh:
                for idx, line in enumerate(fh):
                    if idx < start_pos:
                        continue
                    if max_items is not None and stats["processed"] >= max_items:
                        break
                    line = line.strip()
                    if not line:
                        continue
                    stats["processed"] += 1
                    try:
                        product = json.loads(line)
                        if not product_matches_countries(product, countries_tag):
                            stats["discarded"] += 1
                            stats["discard_reasons"]["outside_target_countries"] += 1
                            continue
                        row, reason = map_off_product(product)
                    except Exception as exc:
                        stats["errors"] += 1
                        if disc_fh:
                            disc_fh.write(json.dumps({"source": "openfoodfacts", "line": idx, "error": str(exc)}, ensure_ascii=False) + "\n")
                        continue
                    if reason or not row:
                        stats["discarded"] += 1
                        stats["discard_reasons"][reason or "unknown"] += 1
                        if disc_fh:
                            disc_fh.write(json.dumps({"source": "openfoodfacts", "source_id": product.get("code"), "reason": reason}, ensure_ascii=False) + "\n")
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
            api_page_size = min(batch_size, 100)
            while True:
                if max_items is not None and stats["processed"] >= max_items:
                    break
                products, _count = fetch_off_page(page, api_page_size, category_tag, countries_tag)
                if not products:
                    stats["exhausted"] = True
                    flush_batch(page - 1, True)
                    break
                stats["pages_completed"] += 1
                processed_this_page = 0
                for product in products:
                    if max_items is not None and stats["processed"] >= max_items:
                        break
                    stats["processed"] += 1
                    processed_this_page += 1
                    try:
                        row, reason = map_off_product(product)
                    except Exception as exc:
                        stats["errors"] += 1
                        if disc_fh:
                            disc_fh.write(json.dumps({"source": "openfoodfacts", "error": str(exc)}, ensure_ascii=False) + "\n")
                        continue
                    if reason or not row:
                        stats["discarded"] += 1
                        stats["discard_reasons"][reason or "unknown"] += 1
                        continue
                    if not checkpoint_db.check_and_register(row):
                        stats["duplicates"] += 1
                        continue
                    stats["by_category"][row["category"]] += 1
                    stats["by_translation_status"][row["translation_status"]] += 1
                    batch.append(row)
                cursor_page, is_last, page_complete = api_page_checkpoint(
                    page, len(products), processed_this_page,
                    len(products) < api_page_size,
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
        "dataset": "openfoodfacts",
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
    parser = argparse.ArgumentParser(description="Importador masivo Open Food Facts para Nutremio.")
    parser.add_argument("--mode", choices=["api", "bulk-jsonl"], default="api")
    parser.add_argument("--input", type=Path, help="Ruta a openfoodfacts-products.jsonl.gz o .jsonl")
    parser.add_argument("--category-tag", type=str, default=None)
    parser.add_argument("--countries-tag", type=str, default="spain|chile|mexico|argentina|colombia|peru")
    parser.add_argument("--batch-size", type=int, default=100)
    parser.add_argument("--max-items", type=int, default=None)
    parser.add_argument("--no-resume", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--checkpoint-db", type=Path, default=Path(".cache/nutremio_import_state.sqlite"))
    parser.add_argument("--output-jsonl", type=Path, default=None)
    parser.add_argument("--discarded-log", type=Path, default=Path(".cache/off_discarded.jsonl"))
    args = parser.parse_args()

    db = LocalCheckpointDB(args.checkpoint_db)
    try:
        res = run_openfoodfacts_import(
            mode=args.mode,
            input_path=args.input,
            checkpoint_db=db,
            category_tag=args.category_tag,
            countries_tag=args.countries_tag,
            batch_size=args.batch_size,
            max_items=args.max_items,
            resume=not args.no_resume,
            dry_run=args.dry_run,
            output_jsonl=args.output_jsonl,
            discarded_log=args.discarded_log,
        )
    finally:
        db.close()

    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
