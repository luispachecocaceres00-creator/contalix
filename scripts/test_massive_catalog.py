#!/usr/bin/env python3
"""Pruebas reales de integración para el pipeline masivo de Nutremio (sin inventar cifras)."""

from __future__ import annotations

import gzip
import json
import re
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = ROOT_DIR / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from import_all_catalog import ingest_local_legumes
from import_openfoodfacts_bulk import fetch_off_page, map_off_product, product_matches_countries, run_openfoodfacts_import
from import_usda_bulk import map_usda_record, run_usda_import
from nutremio_catalog_core import (
    CATEGORIES,
    DATASET_PRIORITY,
    LocalCheckpointDB,
    api_page_checkpoint,
    checkpoint_dataset_name,
    assess_quality,
    classify_food,
    extract_off_nutrition,
    extract_usda_nutrition,
    translate_food_name,
    catalog_v2_payload,
    supabase_upsert_foods,
)


def make_usda_item(
    fdc_id: int,
    description: str,
    data_type: str = "SR Legacy",
    raw_category: str = "",
    calories: float | None = 150.0,
    protein: float | None = 10.0,
    carbs: float | None = 15.0,
    fat: float | None = 5.0,
    cholesterol: float | None = 20.0,
    brand: str | None = None,
) -> dict:
    nutrients = []
    if calories is not None:
        nutrients.append({"nutrientId": 1008, "value": calories, "unitName": "kcal"})
    if protein is not None:
        nutrients.append({"nutrientId": 1003, "value": protein, "unitName": "g"})
    if carbs is not None:
        nutrients.append({"nutrientId": 1005, "value": carbs, "unitName": "g"})
    if fat is not None:
        nutrients.append({"nutrientId": 1004, "value": fat, "unitName": "g"})
    if cholesterol is not None:
        nutrients.append({"nutrientId": 1253, "value": cholesterol, "unitName": "mg"})
    nutrients.extend([
        {"nutrientId": 1087, "value": 80.0, "unitName": "mg"},
        {"nutrientId": 1089, "value": 1.5, "unitName": "mg"},
        {"nutrientId": 1093, "value": 45.0, "unitName": "mg"},
        {"nutrientId": 1162, "value": 4.0, "unitName": "mg"},
    ])
    return {
        "fdcId": fdc_id,
        "description": description,
        "dataType": data_type,
        "foodCategory": raw_category,
        "brandOwner": brand,
        "foodNutrients": nutrients,
    }


class MassiveCatalogTests(unittest.TestCase):
    def test_v2_import_persists_pending_duplicate_and_error_logs(self):
        migration = (
            ROOT_DIR / "supabase" / "migrations"
            / "202612110003_catalog_v2_import.sql"
        ).read_text(encoding="utf-8")
        self.assertGreaterEqual(
            migration.count("insert into public.food_import_log"),
            4,
        )
        for outcome in ("'pending_review'", "'duplicate'", "'error'"):
            self.assertIn(outcome, migration)
        self.assertIn("on conflict (source_dataset, source_id) do update", migration)
        self.assertIn("jsonb_typeof(r->'unknown_terms') = 'array'", migration)
        self.assertIn("delete from public.food_import_log", migration)

    def test_v2_import_removes_existing_micronutrient_keys_by_text_array(self):
        migration = (
            ROOT_DIR / "supabase" / "migrations"
            / "202612110003_catalog_v2_import.sql"
        ).read_text(encoding="utf-8")
        self.assertIn(
            "from jsonb_object_keys(e.micronutrients) as keys(key)",
            migration,
        )
        self.assertIn("array_agg(keys.key)", migration)
        self.assertNotIn(
            "array_agg(k) from jsonb_object_keys(e.micronutrients) as k",
            migration,
        )

    def test_v2_preparation_constraint_preserves_legacy_unknown_state(self):
        migration = (
            ROOT_DIR / "supabase" / "migrations"
            / "202612110001_catalog_v2_schema.sql"
        ).read_text(encoding="utf-8")
        constraint = migration.split(
            "add constraint foods_preparation_state_check", 1
        )[1].split(";", 1)[0]
        self.assertIn("'as_sold'", constraint)
        # La migración legacy 202612100001 ya permitía 'unknown'.
        # V2 no debe fallar al validar filas existentes con ese estado.
        self.assertIn("'unknown'", constraint)

    def test_v2_migration_only_locks_the_57_known_curated_seeds(self):
        migration = (
            ROOT_DIR / "supabase" / "migrations"
            / "202612110001_catalog_v2_schema.sql"
        ).read_text(encoding="utf-8")
        seed_data = json.loads(
            (ROOT_DIR / "data" / "legumes_catalog.json").read_text(encoding="utf-8")
        )
        seed_ids = {food["id"] for food in seed_data["foods"]}
        self.assertEqual(len(seed_ids), 57)
        self.assertIn("add column if not exists verification_level text not null default 'unverified'", migration)
        self.assertIn("where id = any(array[", migration)
        self.assertIn("set source_dataset = 'curated_seed'", migration)
        self.assertIn("locked = true", migration)
        self.assertIn("source_dataset <> 'legacy_unclassified'", migration)
        self.assertNotIn(
            "update public.foods set locked = true where verification_level = 'curated'",
            migration,
        )
        # Todos los IDs del archivo local deben quedar incluidos en el backfill SQL.
        for seed_id in seed_ids:
            self.assertIn(f"'{seed_id}'", migration)

    def test_v2_search_matches_rls_translation_visibility(self):
        migration = (
            ROOT_DIR / "supabase" / "migrations"
            / "202612110002_catalog_v2_search.sql"
        ).read_text(encoding="utf-8")
        visibility_filter = (
            "coalesce(f.translation_status, 'verified') "
            "in ('verified', 'translated')"
        )
        # search_foods_v2 tiene dos caminos: coincidencia normal y tolerancia a erratas.
        self.assertEqual(migration.count(visibility_filter), 2)
        self.assertIn("traducción verificada", migration)

    def test_migration_versions_are_unique_and_v2_order_is_stable(self):
        migration_dir = ROOT_DIR / "supabase" / "migrations"
        versions = {}
        migration_files = list(migration_dir.glob("*.sql"))
        self.assertTrue(migration_files, f"No migration files found in {migration_dir}")
        for migration_path in migration_files:
            version = migration_path.stem.split("_", 1)[0]
            if len(version) == 12 and version.isdigit():
                self.assertNotIn(version, versions, f"Migration version collision: {version}")
                versions[version] = migration_path.name
        self.assertEqual(
            [versions.get(v) for v in ("202612110001", "202612110002", "202612110003", "202612110004")],
            [
                "202612110001_catalog_v2_schema.sql",
                "202612110002_catalog_v2_search.sql",
                "202612110003_catalog_v2_import.sql",
                "202612110004_massive_catalog_pipeline.sql",
            ],
        )
        legacy_pipeline = (migration_dir / "202612110004_massive_catalog_pipeline.sql").read_text(encoding="utf-8")
        self.assertNotIn("create or replace function public.search_foods(", legacy_pipeline.lower())
        self.assertEqual(versions.get("202612100001"), "202612100001_massive_catalog_pipeline.sql")

    def test_v2_rpc_skips_usda_rows_referenced_by_curated_seeds(self):
        migration = (ROOT_DIR / "supabase" / "migrations" / "202612110003_catalog_v2_import.sql").read_text(encoding="utf-8")
        self.assertIn("curated.source_dataset = 'curated_seed'", migration)
        self.assertIn("curated.fdc_id = (r->>'fdc_id')::integer", migration)
        self.assertIn("v_ins_dup := v_ins_dup + 1;", migration)
        self.assertIn("public.source_priority(r->>'source_dataset') >= public.source_priority(e.source_dataset)", migration)

    def test_openfoodfacts_spanish_field_keeps_original_language_provenance(self):
        row, reason = map_off_product({
            "code": "7801610098765", "product_name_es": "Queso semiduro",
            "product_name": "Semi-hard cheese", "lang": "en", "brands": "Marca",
            "categories_tags": ["en:cheeses"],
            "nutriments": {"energy-kcal_100g": 100, "proteins_100g": 5,
                           "carbohydrates_100g": 1, "fat_100g": 8},
        })
        self.assertIsNone(reason)
        self.assertEqual(row["original_language"], "en")
        self.assertEqual(row["original_name"], "Semi-hard cheese")
        self.assertEqual(row["translation_method"], "openfoodfacts_es")
        self.assertEqual(row["translation_confidence"], 0.9)

    def test_openfoodfacts_bulk_country_filter_uses_any_target_market(self):
        self.assertTrue(product_matches_countries(
            {"countries_tags": ["en:spain", "en:france"]}, "spain|chile|mexico"
        ))
        self.assertTrue(product_matches_countries(
            {"countries_tags_en": ["chile"]}, "spain|chile"
        ))
        self.assertTrue(product_matches_countries(
            {"countries_tags": "en:france|en:chile"}, "spain|chile"
        ))
        self.assertFalse(product_matches_countries(
            {"countries_tags": ["en:france"]}, "spain|chile"
        ))
        self.assertFalse(product_matches_countries({}, "spain|chile"))
        self.assertTrue(product_matches_countries({}, None))

    def test_openfoodfacts_uses_documented_country_filter_parameter(self):
        class FakeResponse:
            def __enter__(self):
                return self
            def __exit__(self, *_args):
                return False
            def read(self):
                return b'{"products": [], "count": 0}'

        with patch("import_openfoodfacts_bulk.urllib.request.urlopen", return_value=FakeResponse()) as mocked:
            fetch_off_page(1, 10, countries_tag="spain|chile")
        request = mocked.call_args.args[0]
        self.assertIn("countries_tags_en=spain%7Cchile", request.full_url)
        self.assertNotIn("countries_tags=", request.full_url)
        with patch("import_openfoodfacts_bulk.urllib.request.urlopen", return_value=FakeResponse()) as mocked:
            fetch_off_page(1, 10, countries_tag="spain,chile")
        self.assertIn("countries_tags_en=spain%7Cchile", mocked.call_args.args[0].full_url)

    def test_api_partial_page_checkpoint_replays_page_without_skipping_items(self):
        self.assertEqual(api_page_checkpoint(4, 100, 25, False), (3, False, False))
        self.assertEqual(api_page_checkpoint(4, 100, 100, False), (4, False, True))
        self.assertEqual(api_page_checkpoint(4, 40, 40, True), (4, True, True))

    def test_migration_versions_are_unique(self):
        migration_dir = ROOT_DIR / "supabase" / "migrations"
        versions = [path.name.split("_", 1)[0] for path in migration_dir.glob("*.sql")]
        self.assertEqual(len(versions), len(set(versions)), "Duplicate Supabase migration versions found")

    def test_python_categories_match_flutter_catalog_ids(self):
        dart_catalog = (ROOT_DIR / "lib" / "domain" / "food_catalog.dart").read_text(encoding="utf-8")
        flutter_ids = set(re.findall(r"FoodCategoryOption\(id: '([^']+)'", dart_catalog))
        python_ids = {category["id"] for category in CATEGORIES}
        self.assertEqual(python_ids, flutter_ids)
        for category in CATEGORIES:
            expected = f"FoodCategoryOption(id: '{category['id']}', label: '{category['label']}')"
            self.assertIn(expected, dart_catalog)

    def test_openfoodfacts_category_map_covers_all_canonical_categories(self):
        off_source = (ROOT_DIR / "supabase" / "functions" / "_shared" / "off.ts").read_text(encoding="utf-8")
        off_ids = set(re.findall(r"\['en:[^']+', '([^']+)'", off_source))
        off_ids.add("comidas_preparadas")  # fallback seguro para productos sin categoría
        python_ids = {category["id"] for category in CATEGORIES}
        self.assertTrue(python_ids.issubset(off_ids), f"OFF categories missing: {sorted(python_ids - off_ids)}")

    def test_local_seed_report_does_not_claim_remote_import_without_sync_flag(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db = LocalCheckpointDB(Path(tmpdir) / "local-only.sqlite")
            try:
                with patch.dict("os.environ", {"NUTREMIO_SYNC_LOCAL": ""}):
                    result = ingest_local_legumes(db, dry_run=False)
                self.assertEqual(result["prepared"], 57)
                self.assertEqual(result["imported"], 0)
                self.assertEqual(result["synced"], 0)
                with patch.dict("os.environ", {
                    "NUTREMIO_SYNC_LOCAL": "1",
                    "SUPABASE_URL": "https://example.supabase.co",
                    "SUPABASE_SERVICE_ROLE_KEY": "test",
                }):
                    with patch("import_all_catalog.supabase_upsert_foods") as upload:
                        synced = ingest_local_legumes(db, dry_run=False)
                upload.assert_called_once()
                self.assertEqual(len(upload.call_args.args[2]), 57)
                self.assertEqual(synced["imported"], 57)
                self.assertEqual(synced["synced"], 57)
            finally:
                db.close()

    def test_unclassified_foods_remain_pending_and_unverified(self):
        category, subcategory, food_type, is_recipe, reason = classify_food(
            description="Quorvex specimen", raw_category="", categories_tags=[], is_branded=False
        )
        self.assertEqual(category, "comidas_preparadas")
        self.assertEqual(subcategory, "sin_clasificar")
        self.assertEqual(food_type, "generic")
        self.assertFalse(is_recipe)
        self.assertIsNone(reason)
        prepared = classify_food(
            description="Ready meal chicken curry", raw_category="", categories_tags=[], is_branded=False
        )
        self.assertEqual(prepared[:3], ("comidas_preparadas", "plato_preparado", "prepared_food"))
        self.assertFalse(prepared[3])
        row = catalog_v2_payload({
            "id": "unknown-food", "canonical_key": "unknown-food",
            "name_es": "Producto desconocido", "dataset": "sr_legacy",
            "source_id": "unknown-1", "review_status": "pending_review",
        })
        self.assertEqual(row["verification_level"], "unverified")
        off_row, off_reason = map_off_product({
            "code": "7801610012345", "product_name_es": "Producto desconocido",
            "brands": "Marca", "categories_tags": [],
            "nutriments": {"energy-kcal_100g": 100, "proteins_100g": 5,
                           "carbohydrates_100g": 10, "fat_100g": 4},
        })
        self.assertIsNone(off_reason)
        self.assertEqual(off_row["subcategory"], "sin_clasificar")
        self.assertEqual(off_row["review_status"], "pending_review")

    def test_checkpoint_dataset_mapping_preserves_curated_and_source_priority(self):
        self.assertEqual(DATASET_PRIORITY["local_curated"], 100)
        self.assertEqual(DATASET_PRIORITY["foundation"], 90)
        self.assertEqual(DATASET_PRIORITY["sr_legacy"], 80)
        self.assertEqual(DATASET_PRIORITY["ciqual"], 75)
        self.assertEqual(DATASET_PRIORITY["fndds"], 60)
        self.assertEqual(DATASET_PRIORITY["openfoodfacts"], 40)
        self.assertEqual(DATASET_PRIORITY["branded"], 30)
        schema_sql = (ROOT_DIR / "supabase" / "migrations" / "202612110001_catalog_v2_schema.sql").read_text(encoding="utf-8")
        dedup_ts = (ROOT_DIR / "supabase" / "functions" / "_shared" / "dedup.ts").read_text(encoding="utf-8")
        for dataset, priority in (
            ("curated_seed", 100), ("usda_foundation", 90), ("usda_sr_legacy", 80),
            ("ciqual", 75), ("usda_fndds", 60), ("open_food_facts", 40), ("usda_branded", 30),
        ):
            self.assertRegex(schema_sql, rf"when '{dataset}'\s+then {priority}")
            self.assertRegex(dedup_ts, rf"\b{dataset}:\s*{priority}\b")
        self.assertIn("?? 10", dedup_ts)
        self.assertEqual(checkpoint_dataset_name("curated_seed"), "local_curated")
        self.assertEqual(checkpoint_dataset_name("usda_branded"), "branded")
        self.assertEqual(checkpoint_dataset_name("ciqual"), "ciqual")
        self.assertEqual(checkpoint_dataset_name("open_food_facts"), "openfoodfacts")

    def test_00_legacy_rows_are_converted_to_catalog_v2_contract(self):
        source = {
            "id": "usda-123", "canonical_key": "usda-fdc-123",
            "name_es": "Pechuga de pollo", "original_name": "Chicken breast",
            "original_language": "en", "source_id": "123", "source": "USDA",
            "dataset": "sr_legacy", "translation_status": "translated",
            "review_status": "approved", "verification_level": "curated", "calories": 120, "protein": 22.5,
            "carbohydrates": 0, "fat": 2.6, "micronutrients": {"iron": 0.4},
            "completeness_score": 90, "quality_score": 88, "barcode": None, "cholesterol": 55, "salt": 0.2,
        }
        row = catalog_v2_payload(source)
        self.assertEqual(row["source_dataset"], "usda_sr_legacy")
        self.assertEqual(catalog_v2_payload({"dataset": "branded"})["source_dataset"], "usda_branded")
        curated = catalog_v2_payload({
            "id": "lentejas-verdes-secas", "canonical_key": "legumbres|lentejas|verdes|dry_raw|generic",
            "name_es": "Lentejas verdes secas", "source_id": "172420",
            "dataset": "local_curated", "translation_status": "verified",
        })
        self.assertEqual(curated["source_dataset"], "curated_seed")
        self.assertEqual(curated["verification_level"], "curated")
        self.assertEqual(curated["translation_method"], "manual")
        self.assertEqual(curated["translation_confidence"], 1.0)
        self.assertEqual(catalog_v2_payload({"dataset": "openfoodfacts"})["source_dataset"], "open_food_facts")
        self.assertEqual(row["review_status"], "approved")
        self.assertEqual(row["verification_level"], "auto_rules")
        self.assertEqual(row["translation_method"], "glossary_v1")
        self.assertEqual(row["translation_confidence"], 0.85)
        self.assertNotIn("dataset", row)
        self.assertNotIn("translation_status", row)
        self.assertNotIn("completeness_score", row)
        self.assertEqual(row["micronutrients"], {"iron": 0.4, "cholesterol": 55, "salt": 0.2})

    def test_00_importer_uses_v2_rpc_not_direct_table_upsert(self):
        class FakeResponse:
            def __enter__(self):
                return self
            def __exit__(self, *_args):
                return False
            def read(self):
                return b'{"inserted_approved":1,"errors":[]}'

        row = {
            "id": "off-123", "canonical_key": "off-ean-123", "name_es": "Leche",
            "original_name": "Milk", "original_language": "en", "source_id": "123",
            "source": "Open Food Facts", "dataset": "openfoodfacts",
            "translation_status": "translated", "calories": 60,
        }
        with patch("nutremio_catalog_core.urllib.request.urlopen", return_value=FakeResponse()) as mocked:
            supabase_upsert_foods("https://example.supabase.co", "service-key", [row])
        request = mocked.call_args.args[0]
        self.assertEqual(request.full_url, "https://example.supabase.co/rest/v1/rpc/import_upsert_foods")
        self.assertEqual(json.loads(request.data.decode("utf-8"))["p_rows"][0]["source_dataset"], "open_food_facts")

    def test_01_all_25_categories_covered_and_recipes_filtered(self):
        samples = [
            ("Whole milk", "Dairy and Egg Products", False, "lacteos"),
            ("Cheddar cheese", "Dairy and Egg Products", False, "quesos"),
            ("Whole wheat bread", "Baked Products", False, "panes"),
            ("All-purpose wheat flour", "Cereal Grains and Pasta", False, "harinas_panaderia"),
            ("White rice, cooked", "Cereal Grains and Pasta", False, "cereales_granos"),
            ("Spaghetti, cooked", "Cereal Grains and Pasta", False, "pastas"),
            ("Beef steak, grilled", "Beef Products", False, "carnes"),
            ("Chicken breast, cooked", "Poultry Products", False, "aves"),
            ("Smoked ham", "Sausages and Luncheon Meats", False, "embutidos"),
            ("Canned tuna", "Finfish and Shellfish Products", False, "pescados_mariscos"),
            ("Whole egg, boiled", "Dairy and Egg Products", False, "huevos"),
            ("Black beans, cooked", "Legumes and Legume Products", False, "legumbres"),
            ("Fresh apple, raw", "Fruits and Fruit Juices", False, "frutas"),
            ("Spinach, raw", "Vegetables and Vegetable Products", False, "verduras"),
            ("Almonds, raw", "Nut and Seed Products", False, "frutos_secos_semillas"),
            ("Extra virgin olive oil", "Fats and Oils", False, "aceites_grasas"),
            ("Orange juice", "Fruits and Fruit Juices", False, "jugos"),
            ("Cola soda", "Beverages", True, "refrescos"),
            ("Cola Zero sugar free", "Beverages", True, "bebidas_sin_azucar"),
            ("Almond milk unsweetened", "Beverages", True, "cafe_te_vegetales"),
            ("Dark chocolate", "Sweets", True, "dulces_snacks"),
            ("Frozen cheese pizza", "Meals, Entrees, and Side Dishes", True, "comidas_preparadas"),
            ("Tomato sauce", "Soups, Sauces, and Gravies", True, "salsas_condimentos"),
            ("Frozen vegetables mix", "Vegetables and Vegetable Products", True, "congelados_conservas"),
            ("Whey protein powder", "Dietary Supplements", True, "suplementos"),
        ]
        seen = set()
        for desc, raw_cat, is_branded, expected_cat in samples:
            cat, _sub, _ft, is_recipe, discard = classify_food(desc, raw_cat, is_branded=is_branded)
            self.assertIsNone(discard)
            self.assertFalse(is_recipe)
            self.assertEqual(cat, expected_cat, f"Fallo categoría para {desc}: {cat}")
            seen.add(cat)
        self.assertEqual(seen, {c["id"] for c in CATEGORIES})

        # Recetas y no-alimentarios deben excluirse
        _, _, _, is_rec, _ = classify_food("Homemade lasagna recipe")
        self.assertTrue(is_rec)
        _, _, _, _, disc = classify_food("Dry dog food chicken flavor")
        self.assertEqual(disc, "non_food_item")

    def test_02_spanish_translation_and_english_leak_detection(self):
        cases = [
            ("Whole milk", "lacteos", None, False, "Leche entera"),
            ("Greek yogurt", "lacteos", None, False, "Yogur griego"),
            ("Chicken breast, cooked", "aves", None, False, "Pechuga de pollo, cocido"),
            ("Whole wheat bread", "panes", None, False, "Pan integral de trigo"),
            ("Canned tuna", "pescados_mariscos", None, False, "Atún en conserva"),
        ]
        for orig, cat, brand, is_branded, expected_substr in cases:
            name_es, _st, _lbl, _lang, status = translate_food_name(orig, cat, brand, is_branded)
            self.assertIn(expected_substr.lower(), name_es.lower())
            self.assertIn(status, ("verified", "translated"))

        # Texto completamente en inglés no cubierto queda marcado como 'untranslated' para no filtrarse al buscador
        name_un, _, _, _, status_un = translate_food_name("Beef brisket smoked artisanal glaze", "carnes")
        self.assertEqual(status_un, "untranslated", f"Esperado untranslated para {name_un}")

    def test_03_null_vs_zero_and_corrupt_outliers(self):
        macros, micros = extract_usda_nutrition([
            {"nutrientId": 1008, "value": 0, "unitName": "kcal"},
            {"nutrientId": 1005, "value": 0, "unitName": "g"},
            {"nutrientId": 1253, "value": 0, "unitName": "mg"},
        ])
        self.assertEqual(macros["calories"], 0.0)
        self.assertEqual(macros["carbohydrates"], 0.0)
        self.assertEqual(macros["cholesterol"], 0.0)
        self.assertIsNone(macros["protein"])
        self.assertNotIn("iron", micros)

        # Outliers imposibles descartados
        bad_macros, bad_micros = extract_off_nutrition({"energy-kcal_100g": 4500, "fat_100g": 10})
        valid, reason, *_ = assess_quality(bad_macros, bad_micros, "openfoodfacts")
        self.assertFalse(valid)
        self.assertEqual(reason, "implausible_calories_over_950")

    def test_04_raw_vs_cooked_not_merged_and_dedup_priority(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = LocalCheckpointDB(Path(tmp) / "state.sqlite")
            try:
                raw_chicken, _ = map_usda_record(
                    make_usda_item(1001, "Chicken breast, raw", "Foundation", "Poultry Products", calories=120, protein=22.5, carbs=0, fat=2.6),
                    "foundation",
                )
                cooked_chicken, _ = map_usda_record(
                    make_usda_item(1002, "Chicken breast, cooked", "Foundation", "Poultry Products", calories=165, protein=31.0, carbs=0, fat=3.6),
                    "foundation",
                )
                dup_sr_legacy, _ = map_usda_record(
                    make_usda_item(1003, "Chicken breast, raw", "SR Legacy", "Poultry Products", calories=120, protein=22.5, carbs=0, fat=2.6),
                    "sr_legacy",
                )
                self.assertTrue(db.check_and_register(raw_chicken))
                # Cocido NO se fusiona con crudo aunque tengan mismo alimento base
                self.assertTrue(db.check_and_register(cooked_chicken))
                # Duplicado de menor prioridad (SR Legacy vs Foundation) es rechazado como duplicado
                self.assertFalse(db.check_and_register(dup_sr_legacy))
            finally:
                db.close()

    def test_05_bulk_streaming_zip_and_gzip_resume(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            zip_path = tmp / "usda_sample.zip"
            usda_records = [
                make_usda_item(2001, "Whole milk", "Foundation", "Dairy", calories=61, protein=3.2, carbs=4.8, fat=3.3),
                make_usda_item(2002, "Greek yogurt", "SR Legacy", "Dairy", calories=59, protein=10.2, carbs=3.6, fat=0.4),
                make_usda_item(2003, "Chicken breast, cooked", "SR Legacy", "Poultry", calories=165, protein=31.0, carbs=0.0, fat=3.6),
                make_usda_item(2004, "Bad empty item", "SR Legacy", "Dairy", calories=None, protein=None, carbs=None, fat=None),
            ]
            with zipfile.ZipFile(zip_path, "w") as zf:
                zf.writestr("foundation.json", json.dumps({"FoundationFoods": usda_records}))

            off_gz = tmp / "off_sample.jsonl.gz"
            off_products = [
                {
                    "code": "7801620001234",
                    "product_name_es": "Leche entera Soprole",
                    "brands": "Soprole",
                    "categories": "Leches enteras",
                    "categories_tags": ["en:milks"],
                    "countries_tags": ["en:chile"],
                    "nutriments": {"energy-kcal_100g": 60, "proteins_100g": 3.1, "carbohydrates_100g": 4.7, "fat_100g": 3.1, "salt_100g": 0.12},
                },
                {
                    "code": "7801620009999",
                    "product_name_es": "Bebida cola sin azúcar",
                    "brands": "ZeroCola",
                    "categories": "Refrescos light",
                    "categories_tags": ["en:diet-sodas"],
                    "countries_tags": ["en:chile"],
                    "nutriments": {"energy-kcal_100g": 0, "proteins_100g": 0, "carbohydrates_100g": 0, "fat_100g": 0},
                },
            ]
            with gzip.open(off_gz, "wt", encoding="utf-8") as gz:
                for p in off_products:
                    gz.write(json.dumps(p) + "\n")

            db = LocalCheckpointDB(tmp / "cp.sqlite")
            out_jsonl = tmp / "imported.jsonl"
            try:
                # Corrida parcial USDA (max_items=2) y reanudación posterior
                res1 = run_usda_import(
                    dataset="foundation",
                    mode="bulk-json",
                    input_path=zip_path,
                    checkpoint_db=db,
                    batch_size=1,
                    max_items=2,
                    resume=True,
                    dry_run=True,
                    output_jsonl=out_jsonl,
                )
                self.assertEqual(res1["processed"], 2)
                self.assertEqual(res1["imported"], 2)

                res2 = run_usda_import(
                    dataset="foundation",
                    mode="bulk-json",
                    input_path=zip_path,
                    checkpoint_db=db,
                    batch_size=2,
                    max_items=None,
                    resume=True,
                    dry_run=True,
                    output_jsonl=out_jsonl,
                )
                self.assertEqual(res2["processed"], 2)
                self.assertEqual(res2["imported"], 1)
                self.assertEqual(res2["discarded"], 1)
                self.assertTrue(res2["exhausted"])

                # Corrida Open Food Facts gzip streaming
                off_res = run_openfoodfacts_import(
                    mode="bulk-jsonl",
                    input_path=off_gz,
                    checkpoint_db=db,
                    dry_run=True,
                    output_jsonl=out_jsonl,
                )
                self.assertEqual(off_res["processed"], 2)
                self.assertEqual(off_res["imported"], 2)
                self.assertEqual(off_res["by_category"].get("bebidas_sin_azucar"), 1)

                # Integración del catálogo curado local (57 legumbres)
                local_res = ingest_local_legumes(db, dry_run=True, output_jsonl=out_jsonl)
                self.assertEqual(local_res["imported"], 57)
            finally:
                db.close()

    def test_06_per_gram_scaling_consistency(self):
        off_row, reason = map_off_product({
            "code": "1234567890123",
            "product_name_es": "Yogur griego natural",
            "brands": "NutriBrand",
            "categories_tags": ["en:yogurts"],
            "nutriments": {
                "energy-kcal_100g": 100.0,
                "proteins_100g": 8.0,
                "carbohydrates_100g": 4.0,
                "fat_100g": 5.0,
                "salt_100g": 0.15,
                "calcium_100g": 0.12,
            },
        })
        self.assertIsNone(reason)
        self.assertIsNotNone(off_row)
        # Verificar valores base 100 g y escalado manual equivalente a 150 g
        self.assertEqual(off_row["calories"], 100.0)
        self.assertEqual(off_row["salt"], 0.15)
        self.assertEqual(off_row["micronutrients"]["calcium"], 120.0)
        self.assertAlmostEqual(off_row["calories"] * 1.5, 150.0)
        self.assertAlmostEqual(off_row["micronutrients"]["calcium"] * 1.5, 180.0)

    def test_07_curated_legumes_not_duplicated_by_usda(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db = LocalCheckpointDB(Path(tmpdir) / "cp.sqlite")
            try:
                seed_jsonl = Path(tmpdir) / "seed.jsonl"
                local_res = ingest_local_legumes(db, dry_run=True, output_jsonl=seed_jsonl)
                self.assertEqual(local_res["imported"], 57)
                seed_rows = [json.loads(line) for line in seed_jsonl.read_text(encoding="utf-8").splitlines()]
                proxy_rows = [row for row in seed_rows if row.get("is_proxy_data")]
                self.assertGreater(len(proxy_rows), 0)
                fdc_counts = {}
                source_id_counts = {}
                for row in seed_rows:
                    source_id_counts[row["source_id"]] = source_id_counts.get(row["source_id"], 0) + 1
                    if row.get("fdc_id") is not None:
                        fdc_counts[row["fdc_id"]] = fdc_counts.get(row["fdc_id"], 0) + 1
                expected_proxy_ids = {
                    row["source_id"] for row in seed_rows
                    if source_id_counts[row["source_id"]] > 1
                    or (row.get("fdc_id") is not None and fdc_counts[row["fdc_id"]] > 1)
                }
                self.assertEqual({row["source_id"] for row in proxy_rows}, expected_proxy_ids)

                # fdcId 172420 pertenece a "lentejas-verdes-secas" en data/legumes_catalog.json
                usda_dup, reason = map_usda_record(
                    make_usda_item(
                        172420,
                        "Lentils, raw",
                        "SR Legacy",
                        "Legumes and Legume Products",
                        calories=352,
                        protein=24.6,
                        carbs=63.4,
                        fat=1.1,
                    ),
                    "sr_legacy",
                )
                self.assertIsNone(reason)
                self.assertIsNotNone(usda_dup)
                self.assertFalse(db.check_and_register(usda_dup))
            finally:
                db.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
