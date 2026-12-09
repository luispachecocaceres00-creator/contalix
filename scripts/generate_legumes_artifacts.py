#!/usr/bin/env python3
"""Valida data/legumes_catalog.json y genera supabase/seed_legumes.sql y lib/data/legumes_catalog.dart."""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = ROOT / "data" / "legumes_catalog.json"
SQL_OUT = ROOT / "supabase" / "seed_legumes.sql"
DART_OUT = ROOT / "lib" / "data" / "legumes_catalog.dart"

VALID_STATES = {
    "dry_raw",
    "cooked",
    "canned_drained",
    "canned_liquid",
    "frozen",
    "sprouted_raw",
    "prepared",
}

MICRO_KEYS = [
    "sodium",
    "potassium",
    "calcium",
    "iron",
    "magnesium",
    "zinc",
    "phosphorus",
    "copper",
    "manganese",
    "selenium",
    "vitaminA",
    "vitaminC",
    "vitaminD",
    "vitaminE",
    "vitaminK",
    "vitaminB1",
    "vitaminB2",
    "vitaminB3",
    "vitaminB5",
    "vitaminB6",
    "vitaminB9",
    "vitaminB12",
]

ALL_NUTRIENT_KEYS = [
    "calories",
    "protein",
    "carbohydrates",
    "fat",
    "saturatedFat",
    "monounsaturatedFat",
    "polyunsaturatedFat",
    "fiber",
    "sugars",
] + MICRO_KEYS


def normalize_text(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text.lower())
    stripped = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", stripped).strip()


def build_search_text(food: dict) -> str:
    parts = [
        food["name"],
        food["category"],
        food["subcategory"],
        food["variety"],
        food["preparationLabel"],
        food["preparationState"],
        food.get("brandName") or "",
        food["sourceDescription"],
        *food.get("synonyms", []),
        *food.get("regionalNames", []),
    ]
    return normalize_text(" ".join(p for p in parts if p))


def validate_catalog(data: dict) -> list[dict]:
    foods = data.get("foods", [])
    if not isinstance(foods, list) or not foods:
        raise ValueError("El catálogo no contiene alimentos.")

    seen_ids: set[str] = set()
    seen_keys: set[str] = set()
    by_variety: dict[tuple[str, str], dict[str, dict]] = {}

    for food in foods:
        fid = food["id"]
        ckey = food["canonicalKey"]
        if fid in seen_ids:
            raise ValueError(f"ID duplicado: {fid}")
        if ckey in seen_keys:
            raise ValueError(f"canonicalKey duplicada: {ckey}")
        seen_ids.add(fid)
        seen_keys.add(ckey)

        state = food["preparationState"]
        if state not in VALID_STATES:
            raise ValueError(f"Estado inválido en {fid}: {state}")

        for req in ("source", "sourceId", "sourceDescription", "referenceUnit", "referenceAmount"):
            if not food.get(req):
                raise ValueError(f"Falta campo de trazabilidad '{req}' en {fid}")

        nutrition = food["nutrition"]
        for key in ALL_NUTRIENT_KEYS:
            val = nutrition.get(key)
            if val is not None and (not isinstance(val, (int, float)) or val < 0):
                raise ValueError(f"Valor inválido para {key} en {fid}: {val}")

        if nutrition.get("calories") is None:
            raise ValueError(f"Faltan calorías en {fid}")

        by_variety.setdefault((food["subcategory"], food["variety"]), {})[state] = food

    # Verificar que seco/crudo y cocido tengan valores distintos cuando ambos son semillas maduras
    for (subcat, variety), states in by_variety.items():
        if "dry_raw" in states and "cooked" in states:
            dry = states["dry_raw"]["nutrition"]
            cooked = states["cooked"]["nutrition"]
            # Las arvejas verdes frescas (81 kcal) y habas tiernas no son semillas secas,
            # pero si dry_raw > 250 kcal entonces es grano seco y debe superar ampliamente al cocido.
            if dry["calories"] > 250 and dry["calories"] <= cooked["calories"]:
                raise ValueError(
                    f"Inconsistencia seco vs cocido en {subcat}/{variety}: "
                    f"{dry['calories']} vs {cooked['calories']}"
                )

    return foods


def sql_str(value: str | None) -> str:
    if value is None:
        return "null"
    escaped = value.replace("'", "''")
    return f"'{escaped}'"


def sql_num(value: float | int | None) -> str:
    if value is None:
        return "null"
    return str(value)


def sql_text_array(items: list[str]) -> str:
    if not items:
        return "'{}'::text[]"
    inner = ", ".join(sql_str(x) for x in items)
    return f"array[{inner}]::text[]"


def generate_sql(foods: list[dict], incorporated_at: str) -> str:
    lines = [
        "-- Archivo generado automáticamente desde data/legumes_catalog.json.",
        "-- Idempotente: inserta o actualiza sin duplicar ni borrar registros existentes.",
        "",
    ]

    for food in foods:
        n = food["nutrition"]
        micros = {k: n[k] for k in MICRO_KEYS if n.get(k) is not None}
        search_text = build_search_text(food)
        portions_json = json.dumps(food.get("portions", []), ensure_ascii=False)
        micros_json = json.dumps(micros, ensure_ascii=False)

        stmt = (
            "insert into public.foods (\n"
            "  id, canonical_key, name, category, subcategory, variety,\n"
            "  preparation_state, preparation_label, brand_name, is_branded,\n"
            "  synonyms, regional_names, source, source_id, fdc_id,\n"
            "  source_description, reference_unit, reference_amount,\n"
            "  calories, protein, carbohydrates, fat,\n"
            "  saturated_fat, monounsaturated_fat, polyunsaturated_fat,\n"
            "  fiber, sugars, micronutrients, portions, notes,\n"
            "  search_text, incorporated_at, updated_at\n"
            ") values (\n"
            f"  {sql_str(food['id'])}, {sql_str(food['canonicalKey'])}, {sql_str(food['name'])},\n"
            f"  {sql_str(food['category'])}, {sql_str(food['subcategory'])}, {sql_str(food['variety'])},\n"
            f"  {sql_str(food['preparationState'])}, {sql_str(food['preparationLabel'])},\n"
            f"  {sql_str(food.get('brandName'))}, {'true' if food.get('isBranded') else 'false'},\n"
            f"  {sql_text_array(food.get('synonyms', []))}, {sql_text_array(food.get('regionalNames', []))},\n"
            f"  {sql_str(food['source'])}, {sql_str(food['sourceId'])}, {sql_num(food.get('fdcId'))},\n"
            f"  {sql_str(food['sourceDescription'])}, {sql_str(food['referenceUnit'])}, {sql_num(food['referenceAmount'])},\n"
            f"  {sql_num(n.get('calories'))}, {sql_num(n.get('protein'))}, {sql_num(n.get('carbohydrates'))}, {sql_num(n.get('fat'))},\n"
            f"  {sql_num(n.get('saturatedFat'))}, {sql_num(n.get('monounsaturatedFat'))}, {sql_num(n.get('polyunsaturatedFat'))},\n"
            f"  {sql_num(n.get('fiber'))}, {sql_num(n.get('sugars'))},\n"
            f"  {sql_str(micros_json)}::jsonb, {sql_str(portions_json)}::jsonb, {sql_str(food.get('notes'))},\n"
            f"  {sql_str(search_text)}, {sql_str(incorporated_at)}::timestamptz, {sql_str(incorporated_at)}::timestamptz\n"
            ")\n"
            "on conflict (id) do update set\n"
            "  canonical_key = excluded.canonical_key,\n"
            "  name = excluded.name,\n"
            "  category = excluded.category,\n"
            "  subcategory = excluded.subcategory,\n"
            "  variety = excluded.variety,\n"
            "  preparation_state = excluded.preparation_state,\n"
            "  preparation_label = excluded.preparation_label,\n"
            "  brand_name = excluded.brand_name,\n"
            "  is_branded = excluded.is_branded,\n"
            "  synonyms = excluded.synonyms,\n"
            "  regional_names = excluded.regional_names,\n"
            "  source = excluded.source,\n"
            "  source_id = excluded.source_id,\n"
            "  fdc_id = excluded.fdc_id,\n"
            "  source_description = excluded.source_description,\n"
            "  reference_unit = excluded.reference_unit,\n"
            "  reference_amount = excluded.reference_amount,\n"
            "  calories = excluded.calories,\n"
            "  protein = excluded.protein,\n"
            "  carbohydrates = excluded.carbohydrates,\n"
            "  fat = excluded.fat,\n"
            "  saturated_fat = excluded.saturated_fat,\n"
            "  monounsaturated_fat = excluded.monounsaturated_fat,\n"
            "  polyunsaturated_fat = excluded.polyunsaturated_fat,\n"
            "  fiber = excluded.fiber,\n"
            "  sugars = excluded.sugars,\n"
            "  micronutrients = excluded.micronutrients,\n"
            "  portions = excluded.portions,\n"
            "  notes = excluded.notes,\n"
            "  search_text = excluded.search_text,\n"
            "  updated_at = excluded.updated_at;\n"
        )
        lines.append(stmt)

    return "\n".join(lines)


def dart_literal(value, indent: int = 0) -> str:
    pad = " " * indent
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, str):
        escaped = (
            value.replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("$", "\\$")
            .replace("\n", "\\n")
        )
        return f"'{escaped}'"
    if isinstance(value, list):
        if not value:
            return "[]"
        items = ", ".join(dart_literal(v, indent + 2) for v in value)
        if len(items) < 60:
            return f"[{items}]"
        joined = f",\n{pad}  ".join(dart_literal(v, indent + 2) for v in value)
        return f"[\n{pad}  {joined},\n{pad}]"
    if isinstance(value, dict):
        if not value:
            return "{}"
        entries = []
        for k, v in value.items():
            if v is None:
                continue
            entries.append(f"{pad}  '{k}': {dart_literal(v, indent + 2)}")
        if not entries:
            return "{}"
        return "{\n" + ",\n".join(entries) + f",\n{pad}}}"
    raise TypeError(f"Unsupported type: {type(value)}")


def generate_dart(foods: list[dict], incorporated_at: str) -> str:
    enriched = []
    for food in foods:
        item = dict(food)
        item["updatedAt"] = incorporated_at
        enriched.append(item)

    header = [
        "// GENERATED CODE - NO EDITAR MANUALMENTE.",
        "// Generado por scripts/generate_legumes_artifacts.py desde data/legumes_catalog.json.",
        "",
        "const List<Map<String, dynamic>> legumesCatalogRaw = <Map<String, dynamic>>[",
    ]
    body = []
    for item in enriched:
        body.append("  " + dart_literal(item, 2) + ",")
    footer = ["];", ""]
    return "\n".join(header + body + footer)


def main() -> None:
    data = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    foods = validate_catalog(data)
    incorporated_at = data["incorporatedAt"]

    SQL_OUT.write_text(generate_sql(foods, incorporated_at), encoding="utf-8")
    DART_OUT.parent.mkdir(parents=True, exist_ok=True)
    DART_OUT.write_text(generate_dart(foods, incorporated_at), encoding="utf-8")
    print(f"OK: {len(foods)} alimentos validados -> {SQL_OUT.name} y {DART_OUT.name}")


if __name__ == "__main__":
    main()
