#!/usr/bin/env python3
"""Orquestador unificado del catálogo masivo de Nutremio (Local Curado + USDA + Open Food Facts)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPT_DIR.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from import_openfoodfacts_bulk import run_openfoodfacts_import
from import_usda_bulk import run_usda_import
from nutremio_catalog_core import (
    CATEGORIES,
    LocalCheckpointDB,
    assess_quality,
    normalize_ascii,
    supabase_sync_existing_keys,
    supabase_upsert_foods,
)


def ingest_local_legumes(
    checkpoint_db: LocalCheckpointDB,
    dry_run: bool = False,
    output_jsonl: Path | None = None,
) -> dict[str, Any]:
    catalog_path = ROOT_DIR / "data" / "legumes_catalog.json"
    data = json.loads(catalog_path.read_text(encoding="utf-8"))
    foods = data.get("foods", [])
    fdc_counts = Counter(
        str(food.get("fdcId")) for food in foods if food.get("fdcId") is not None
    )
    source_id_counts = Counter(str(food.get("sourceId")) for food in foods)

    rows: list[dict[str, Any]] = []
    duplicates = 0
    by_category: Counter[str] = Counter()
    sync_requested = os.environ.get("NUTREMIO_SYNC_LOCAL") == "1"
    should_sync = not dry_run and sync_requested

    for food in foods:
        n = food.get("nutrition", {})
        micros = {
            k: v
            for k, v in n.items()
            if k not in (
                "calories", "protein", "carbohydrates", "fat",
                "saturatedFat", "monounsaturatedFat", "polyunsaturatedFat",
                "fiber", "sugars", "cholesterol", "salt",
            )
            and v is not None
        }
        macros = {
            "calories": n.get("calories"),
            "protein": n.get("protein"),
            "carbohydrates": n.get("carbohydrates"),
            "fat": n.get("fat"),
            "saturatedFat": n.get("saturatedFat"),
            "monounsaturatedFat": n.get("monounsaturatedFat"),
            "polyunsaturatedFat": n.get("polyunsaturatedFat"),
            "fiber": n.get("fiber"),
            "sugars": n.get("sugars"),
            "cholesterol": n.get("cholesterol"),
            "salt": n.get("salt"),
        }
        _valid, _reason, comp_score, comp_level, q_score, q_flags = assess_quality(macros, micros, "local_curated")

        search_text = normalize_ascii(
            " ".join(
                p for p in [
                    food["name"], food["category"], food["subcategory"], food["variety"],
                    food["preparationLabel"], food["preparationState"],
                    food.get("brandName") or "", food["sourceDescription"],
                    *food.get("synonyms", []), *food.get("regionalNames", []),
                ] if p
            )
        )

        row = {
            "id": food["id"],
            "canonical_key": food["canonicalKey"],
            "name": food["name"],
            "name_es": food["name"],
            "original_name": food["sourceDescription"],
            "original_language": "fr" if "CIQUAL" in food["source"].upper() else "en",
            "food_type": "branded" if food.get("isBranded") else "generic",
            "popularity_score": int(food.get("popularityScore", 10)),
            "is_recipe": False,
            "category": food["category"],
            "subcategory": food["subcategory"],
            "variety": food["variety"],
            "preparation_state": food["preparationState"],
            "preparation_label": food["preparationLabel"],
            "brand_name": food.get("brandName"),
            "is_branded": bool(food.get("isBranded")),
            "synonyms": food.get("synonyms", []),
            "regional_names": food.get("regionalNames", []),
            "source": food["source"],
            "source_id": str(food["sourceId"]),
            "fdc_id": food.get("fdcId"),
            "is_proxy_data": bool(
                source_id_counts[str(food.get("sourceId"))] > 1
                or (
                    food.get("fdcId") is not None
                    and fdc_counts[str(food.get("fdcId"))] > 1
                )
            ),
            "barcode": None,
            "dataset": "local_curated",
            "source_description": food["sourceDescription"],
            "reference_unit": food["referenceUnit"],
            "reference_amount": food["referenceAmount"],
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
            "portions": food.get("portions", []),
            "notes": food.get("notes"),
            "completeness_score": comp_score,
            "completeness_level": comp_level,
            "quality_score": q_score,
            "quality_flags": q_flags,
            "translation_status": "verified",
            "search_text": search_text,
            "external_refs": [
                {"source": food["source"], "sourceId": str(food["sourceId"]), "dataset": "local_curated", "fdcId": food.get("fdcId")}
            ],
        }
        accepted = checkpoint_db.check_and_register(row)
        if not accepted and not sync_requested:
            duplicates += 1
            continue
        # Una sincronización explícita vuelve a enviar las semillas aunque el checkpoint local
        # ya las conozca; el RPC V2 es idempotente y puede poblar un proyecto remoto vacío.
        by_category[row["category"]] += 1
        rows.append(row)

    if output_jsonl and rows:
        output_jsonl.parent.mkdir(parents=True, exist_ok=True)
        with output_jsonl.open("a", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    if should_sync and rows:
        supabase_url = os.environ.get("SUPABASE_URL", "")
        service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
        if not supabase_url or not service_key:
            raise RuntimeError("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.")
        try:
            supabase_upsert_foods(supabase_url, service_key, rows)
        except Exception:
            # Permite reintentar las semillas locales si el RPC V2 rechaza alguna fila.
            for failed_row in rows:
                checkpoint_db.conn.execute(
                    "DELETE FROM seen_foods WHERE id = ?", (failed_row["id"],)
                )
            checkpoint_db.conn.commit()
            raise

    reported_imported = len(rows) if dry_run or should_sync else 0
    checkpoint_db.save_checkpoint(
        "local", "local_curated", "legumes_catalog.json",
        len(foods), True, len(foods), reported_imported, duplicates, 0,
    )
    return {
        "dataset": "local_curated",
        "processed": len(foods),
        "prepared": len(rows),
        "imported": reported_imported,
        "synced": len(rows) if should_sync else 0,
        "duplicates": duplicates,
        "discarded": 0,
        "errors": 0,
        "by_category": dict(by_category),
        "by_translation_status": {"verified": len(rows)},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Orquestador unificado del catálogo masivo de Nutremio.")
    parser.add_argument("--dry-run", action="store_true", help="Ejecuta sin escribir en Supabase.")
    parser.add_argument("--usda-mode", choices=["api", "bulk-json", "skip"], default="api")
    parser.add_argument("--usda-foundation-file", type=Path)
    parser.add_argument("--usda-sr-legacy-file", type=Path)
    parser.add_argument("--usda-fndds-file", type=Path)
    parser.add_argument("--usda-branded-file", type=Path)
    parser.add_argument("--off-mode", choices=["api", "bulk-jsonl", "skip"], default="api")
    parser.add_argument("--off-file", type=Path)
    parser.add_argument("--max-per-source", type=int, default=None)
    parser.add_argument("--no-resume", action="store_true")
    parser.add_argument("--sync-local", action="store_true", help="Re-sincroniza también las 57 legumbres locales hacia Supabase (por defecto solo se registran para evitar duplicados).")
    parser.add_argument("--checkpoint-db", type=Path, default=Path(".cache/nutremio_import_state.sqlite"))
    parser.add_argument("--output-jsonl", type=Path, default=None)
    args = parser.parse_args()

    if args.sync_local:
        os.environ["NUTREMIO_SYNC_LOCAL"] = "1"

    db = LocalCheckpointDB(args.checkpoint_db)
    summary: list[dict[str, Any]] = []
    combined_categories: Counter[str] = Counter()

    try:
        if not args.dry_run:
            supabase_url = os.environ.get("SUPABASE_URL", "")
            service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
            if not supabase_url or not service_key:
                raise RuntimeError("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.")
            supabase_sync_existing_keys(supabase_url, service_key, db)

        local_res = ingest_local_legumes(db, dry_run=args.dry_run, output_jsonl=args.output_jsonl)
        summary.append(local_res)
        combined_categories.update(local_res["by_category"])

        if args.usda_mode != "skip":
            usda_files = {
                "foundation": args.usda_foundation_file,
                "sr_legacy": args.usda_sr_legacy_file,
                "fndds": args.usda_fndds_file,
                "branded": args.usda_branded_file,
            }
            for ds in ("foundation", "sr_legacy", "fndds", "branded"):
                fpath = usda_files[ds]
                if args.usda_mode == "bulk-json" and not fpath:
                    continue
                res = run_usda_import(
                    dataset=ds,
                    mode=args.usda_mode,
                    input_path=fpath,
                    checkpoint_db=db,
                    max_items=args.max_per_source,
                    resume=not args.no_resume,
                    dry_run=args.dry_run,
                    output_jsonl=args.output_jsonl,
                )
                summary.append(res)
                combined_categories.update(res.get("by_category", {}))

        if args.off_mode != "skip":
            if args.off_mode == "api" or args.off_file:
                res = run_openfoodfacts_import(
                    mode=args.off_mode,
                    input_path=args.off_file,
                    checkpoint_db=db,
                    max_items=args.max_per_source,
                    resume=not args.no_resume,
                    dry_run=args.dry_run,
                    output_jsonl=args.output_jsonl,
                )
                summary.append(res)
                combined_categories.update(res.get("by_category", {}))
    finally:
        db.close()

    report = {
        "dry_run": args.dry_run,
        "datasets": summary,
        "category_coverage": {
            cat["id"]: combined_categories.get(cat["id"], 0)
            for cat in CATEGORIES
        },
        "total_imported": sum(r.get("imported", 0) for r in summary),
        "total_duplicates": sum(r.get("duplicates", 0) for r in summary),
        "total_discarded": sum(r.get("discarded", 0) for r in summary),
        "total_errors": sum(r.get("errors", 0) for r in summary),
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
