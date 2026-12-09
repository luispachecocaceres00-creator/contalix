
#!/usr/bin/env python3
"""Valida el catálogo de legumbres y genera SQL y datos Dart."""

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
    "raw", "dry_raw", "cooked", "boiled", "steamed",
    "baked", "grilled", "roasted", "fried", "dried",
    "canned_drained", "canned_liquid", "frozen",
    "sprouted_raw", "fermented", "pickled", "smoked",
    "prepared",
}

VALID_FOOD_TYPES = {
    "generic", "ingredient", "branded", "prepared_food",
}

MICRO_KEYS = [
    "sodium", "potassium", "calcium", "iron", "magnesium",
    "zinc", "phosphorus", "copper", "manganese", "selenium",
    "vitaminA", "vitaminC", "vitaminD", "vitaminE", "vitaminK",
    "vitaminB1", "vitaminB2", "vitaminB3", "vitaminB5",
    "vitaminB6", "vitaminB9", "vitaminB12",
]

ALL_NUTRIENT_KEYS = [
    "calories", "protein", "carbohydrates", "fat",
    "saturatedFat", "monounsaturatedFat",
    "polyunsaturatedFat", "fiber", "sugars",
] + MICRO_KEYS


def normalize_text(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text.lower())
    stripped = "".join(
        ch for ch in nfkd if not unicodedata.combining(ch)
    )
    return re.sub(r"\s+", " ", stripped).strip()


def original_language(source: str) -> str:
    source_upper = source.upper()

    if "ANSES" in source_upper or "CIQUAL" in source_upper:
        return "fr"

    if "USDA" in source_upper:
        return "en"

    return "und"


def enrich_food(food: dict) -> dict:
    item = dict(food)

    item["name_es"] = food["name"]
    item["original_name"] = food["sourceDescription"]
    item["original_language"] = original_language(food["source"])
    item["food_type"] = (
        "branded" if food.get("isBranded") else "generic"
    )
    item["popularity_score"] = int(
        food.get("popularityScore", 0)
    )
    item["is_recipe"] = False

    return item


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

    seen_ids = set()
    seen_keys = set()
    by_variety = {}

    for original in foods:
        food = enrich_food(original)

        required = (
            "id", "canonicalKey", "name", "category",
            "subcategory", "variety", "preparationState",
            "preparationLabel", "source", "sourceId",
            "sourceDescription", "referenceUnit",
            "referenceAmount",
        )

        for field in required:
            if food.get(field) is None or food.get(field) == "":
                raise ValueError(
                    f"Falta el campo '{field}' en un alimento."
                )

        fid = food["id"]
        ckey = food["canonicalKey"]

        if fid in seen_ids:
            raise ValueError(f"ID duplicado: {fid}")

        if ckey in seen_keys:
            raise ValueError(f"canonicalKey duplicada: {ckey}")

        seen_ids.add(fid)
        seen_keys.add(ckey)

        if food["preparationState"] not in VALID_STATES:
            raise ValueError(
                f"Estado inválido en {fid}: "
                f"{food['preparationState']}"
            )

        if food["food_type"] not in VALID_FOOD_TYPES:
            raise ValueError(
                f"Tipo de alimento inválido en {fid}"
            )

        if food["is_recipe"]:
            raise ValueError(
                f"El catálogo no admite recetas: {fid}"
            )

        nutrition = food.get("nutrition", {})

        for key in ALL_NUTRIENT_KEYS:
            value = nutrition.get(key)

            if value is not None:
                if (
                    not isinstance(value, (int, float))
                    or isinstance(value, bool)
                    or value < 0
                ):
                    raise ValueError(
                        f"Valor inválido para {key} en {fid}: {value}"
                    )

        if nutrition.get("calories") is None:
            raise ValueError(f"Faltan calorías en {fid}")

        if food["referenceAmount"] <= 0:
            raise ValueError(
                f"Cantidad de referencia inválida en {fid}"
            )

        by_variety.setdefault(
            (food["subcategory"], food["variety"]), {}
        )[food["preparationState"]] = food

    for (subcategory, variety), states in by_variety.items():
        if "dry_raw" in states and "cooked" in states:
            dry = states["dry_raw"]["nutrition"]
            cooked = states["cooked"]["nutrition"]

            if (
                dry["calories"] > 250
                and dry["calories"] <= cooked["calories"]
            ):
                raise ValueError(
                    f"Inconsistencia seco vs cocido en "
                    f"{subcategory}/{variety}: "
                    f"{dry['calories']} vs {cooked['calories']}"
                )

    return [enrich_food(food) for food in foods]


def sql_str(value: str | None) -> str:
    if value is None:
        return "null"

    return "'" + str(value).replace("'", "''") + "'"


def sql_num(value) -> str:
    if value is None:
        return "null"

    return str(value)


def sql_text_array(items: list[str]) -> str:
    if not items:
        return "'{}'::text[]"

    inner = ", ".join(sql_str(item) for item in items)
    return f"array[{inner}]::text[]"


def generate_sql(
    foods: list[dict],
    incorporated_at: str,
) -> str:
    lines = [
        "-- Generado automáticamente desde legumes_catalog.json.",
        "-- Compatible con el esquema universal de Nutremio.",
        "-- Actualiza registros existentes sin duplicarlos por ID.",
        "",
    ]

    for food in foods:
        n = food["nutrition"]

        micros = {
            key: n[key]
            for key in MICRO_KEYS
            if n.get(key) is not None
        }

        search_text = build_search_text(food)

        portions_json = json.dumps(
            food.get("portions", []), ensure_ascii=False
        )
        micros_json = json.dumps(
            micros, ensure_ascii=False
        )

        columns = [
            "id", "canonical_key", "name", "name_es",
            "original_name", "original_language",
            "food_type", "popularity_score", "is_recipe",
            "category", "subcategory", "variety",
            "preparation_state", "preparation_label",
            "brand_name", "is_branded",
            "synonyms", "regional_names",
            "source", "source_id", "fdc_id",
            "source_description", "reference_unit",
            "reference_amount",
            "calories", "protein", "carbohydrates", "fat",
            "saturated_fat", "monounsaturated_fat",
            "polyunsaturated_fat", "fiber", "sugars",
            "micronutrients", "portions", "notes",
            "search_text", "incorporated_at", "updated_at",
        ]

        values = [
            sql_str(food["id"]),
            sql_str(food["canonicalKey"]),
            sql_str(food["name"]),
            sql_str(food["name_es"]),
            sql_str(food["original_name"]),
            sql_str(food["original_language"]),
            sql_str(food["food_type"]),
            sql_num(food["popularity_score"]),
            "false",
            sql_str(food["category"]),
            sql_str(food["subcategory"]),
            sql_str(food["variety"]),
            sql_str(food["preparationState"]),
            sql_str(food["preparationLabel"]),
            sql_str(food.get("brandName")),
            "true" if food.get("isBranded") else "false",
            sql_text_array(food.get("synonyms", [])),
            sql_text_array(food.get("regionalNames", [])),
            sql_str(food["source"]),
            sql_str(food["sourceId"]),
            sql_num(food.get("fdcId")),
            sql_str(food["sourceDescription"]),
            sql_str(food["referenceUnit"]),
            sql_num(food["referenceAmount"]),
            sql_num(n.get("calories")),
            sql_num(n.get("protein")),
            sql_num(n.get("carbohydrates")),
            sql_num(n.get("fat")),
            sql_num(n.get("saturatedFat")),
            sql_num(n.get("monounsaturatedFat")),
            sql_num(n.get("polyunsaturatedFat")),
            sql_num(n.get("fiber")),
            sql_num(n.get("sugars")),
            sql_str(micros_json) + "::jsonb",
            sql_str(portions_json) + "::jsonb",
            sql_str(food.get("notes")),
            sql_str(search_text),
            sql_str(incorporated_at) + "::timestamptz",
            sql_str(incorporated_at) + "::timestamptz",
        ]

        updates = [
            column for column in columns
            if column not in ("id", "incorporated_at")
        ]

        statement = (
            "insert into public.foods (\n  "
            + ", ".join(columns)
            + "\n) values (\n  "
            + ",\n  ".join(values)
            + "\n)\non conflict (id) do update set\n  "
            + ",\n  ".join(
                f"{column} = excluded.{column}"
                for column in updates
            )
            + ";"
        )

        lines.append(statement)
        lines.append("")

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

        items = [
            dart_literal(item, indent + 2)
            for item in value
        ]

        if len(", ".join(items)) < 60:
            return "[" + ", ".join(items) + "]"

        joined = f",\n{pad}  ".join(items)
        return f"[\n{pad}  {joined},\n{pad}]"

    if isinstance(value, dict):
        if not value:
            return "{}"

        entries = []

        for key, item in value.items():
            if item is None:
                continue

            entries.append(
                f"{pad}  '{key}': "
                f"{dart_literal(item, indent + 2)}"
            )

        if not entries:
            return "{}"

        return "{\n" + ",\n".join(entries) + f",\n{pad}}}"

    raise TypeError(f"Tipo no compatible: {type(value)}")


def generate_dart(
    foods: list[dict],
    incorporated_at: str,
) -> str:
    enriched = []

    for food in foods:
        item = dict(food)
        item["updatedAt"] = incorporated_at
        enriched.append(item)

    header = [
        "// GENERATED CODE - NO EDITAR MANUALMENTE.",
        "// Generado desde data/legumes_catalog.json.",
        "",
        "const List<Map<String, dynamic>> legumesCatalogRaw = <Map<String, dynamic>>[",
    ]

    body = [
        "  " + dart_literal(item, 2) + ","
        for item in enriched
    ]

    return "\n".join(header + body + ["];", ""])


def main() -> None:
    data = json.loads(
        CATALOG_PATH.read_text(encoding="utf-8")
    )

    foods = validate_catalog(data)
    incorporated_at = data["incorporatedAt"]

    SQL_OUT.write_text(
        generate_sql(foods, incorporated_at),
        encoding="utf-8",
    )

    DART_OUT.parent.mkdir(parents=True, exist_ok=True)

    DART_OUT.write_text(
        generate_dart(foods, incorporated_at),
        encoding="utf-8",
    )

    print(f"OK: {len(foods)} alimentos validados.")
    print(f"SQL generado: {SQL_OUT}")
    print(f"Dart generado: {DART_OUT}")
    print("Nombres en español y trazabilidad conservada.")


if __name__ == "__main__":
    main()
