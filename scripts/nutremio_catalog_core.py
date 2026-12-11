#!/usr/bin/env python3
"""Núcleo compartido para ingesta masiva, traducción, taxonomía, calidad y deduplicación de Nutremio."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

CATEGORIES: list[dict[str, Any]] = [
    {"id": "lacteos", "label": "Lácteos y yogures"},
    {"id": "quesos", "label": "Quesos"},
    {"id": "panes", "label": "Panes"},
    {"id": "harinas_panaderia", "label": "Harinas y panadería"},
    {"id": "cereales_granos", "label": "Arroces, avenas y granos"},
    {"id": "pastas", "label": "Pastas"},
    {"id": "carnes", "label": "Carnes"},
    {"id": "aves", "label": "Pollo y aves"},
    {"id": "embutidos", "label": "Embutidos y fiambres"},
    {"id": "pescados_mariscos", "label": "Pescados y mariscos"},
    {"id": "huevos", "label": "Huevos y derivados"},
    {"id": "legumbres", "label": "Legumbres"},
    {"id": "frutas", "label": "Frutas"},
    {"id": "verduras", "label": "Verduras y hortalizas"},
    {"id": "frutos_secos_semillas", "label": "Frutos secos y semillas"},
    {"id": "aceites_grasas", "label": "Aceites y grasas"},
    {"id": "jugos", "label": "Jugos"},
    {"id": "refrescos", "label": "Refrescos y gaseosas"},
    {"id": "bebidas_sin_azucar", "label": "Bebidas Zero y sin azúcar"},
    {"id": "cafe_te_vegetales", "label": "Café, té y bebidas vegetales"},
    {"id": "dulces_snacks", "label": "Dulces, galletas y snacks"},
    {"id": "comidas_preparadas", "label": "Comidas preparadas"},
    {"id": "salsas_condimentos", "label": "Salsas y condimentos"},
    {"id": "congelados_conservas", "label": "Congelados y conservas"},
    {"id": "suplementos", "label": "Suplementos"},
]

PREPARATION_LABELS: dict[str, str] = {
    "raw": "Crudo",
    "dry_raw": "Seco / Crudo",
    "cooked": "Cocido",
    "boiled": "Hervido",
    "steamed": "Al vapor",
    "baked": "Horneado",
    "grilled": "A la parrilla",
    "roasted": "Asado",
    "fried": "Frito",
    "dried": "Deshidratado",
    "canned_drained": "En conserva (escurrido)",
    "canned_liquid": "En conserva",
    "frozen": "Congelado",
    "sprouted_raw": "Germinado / Crudo",
    "fermented": "Fermentado",
    "pickled": "Encurtido",
    "smoked": "Ahumado",
    "prepared": "Preparado",
    "unknown": "Sin especificar",
}

# Debe coincidir con public.source_priority() en catalog_v2_schema.sql.
DATASET_PRIORITY: dict[str, int] = {
    "local_curated": 100,
    "foundation": 90,
    "sr_legacy": 80,
    "ciqual": 75,
    "fndds": 60,
    "openfoodfacts": 40,
    "branded": 30,
}

NON_FOOD_RE = re.compile(
    r"\b(dog food|cat food|pet food|bird seed|alimento para perros|alimento para gatos|comida para mascotas|tobacco|cigarette|cosmetic|shampoo|soap|detergent|cleaning)\b",
    re.I,
)
RECIPE_RE = re.compile(
    r"\b(recipe|receta|home recipe|homemade from scratch|prepared from recipe|cookbook|preparation instructions)\b",
    re.I,
)
ZERO_LIGHT_RE = re.compile(
    r"\b(zero|diet|light|sugar[\s-]*free|sin azucar|no sugar|0%|cero azucar|zero sugar|stevia|aspartame|sucralose|sin calorias)\b",
    re.I,
)

PHRASE_REPLACEMENTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bwhole milk\b", re.I), "leche entera"),
    (re.compile(r"\bskim milk\b", re.I), "leche descremada"),
    (re.compile(r"\bnonfat milk\b", re.I), "leche descremada"),
    (re.compile(r"\bfat[- ]free milk\b", re.I), "leche descremada"),
    (re.compile(r"\blow[- ]fat milk\b", re.I), "leche semidescremada"),
    (re.compile(r"\breduced[- ]fat milk\b", re.I), "leche semidescremada"),
    (re.compile(r"\blactose[- ]free milk\b", re.I), "leche sin lactosa"),
    (re.compile(r"\bcondensed milk\b", re.I), "leche condensada"),
    (re.compile(r"\bevaporated milk\b", re.I), "leche evaporada"),
    (re.compile(r"\bgreek yogurt\b", re.I), "yogur griego"),
    (re.compile(r"\bplain yogurt\b", re.I), "yogur natural"),
    (re.compile(r"\bnatural yogurt\b", re.I), "yogur natural"),
    (re.compile(r"\bcream cheese\b", re.I), "queso crema"),
    (re.compile(r"\bcottage cheese\b", re.I), "queso cottage"),
    (re.compile(r"\bfresh cheese\b", re.I), "queso fresco"),
    (re.compile(r"\baged cheese\b", re.I), "queso curado"),
    (re.compile(r"\bhard cheese\b", re.I), "queso duro"),
    (re.compile(r"\bsoft cheese\b", re.I), "queso blando"),
    (re.compile(r"\bgoat cheese\b", re.I), "queso de cabra"),
    (re.compile(r"\bparmesan cheese\b", re.I), "queso parmesano"),
    (re.compile(r"\bcheddar cheese\b", re.I), "queso cheddar"),
    (re.compile(r"\bmozzarella cheese\b", re.I), "queso mozzarella"),
    (re.compile(r"\bswiss cheese\b", re.I), "queso suizo"),
    (re.compile(r"\bwhole wheat bread\b", re.I), "pan integral de trigo"),
    (re.compile(r"\bwhole[- ]grain bread\b", re.I), "pan integral"),
    (re.compile(r"\bwhite bread\b", re.I), "pan blanco"),
    (re.compile(r"\bsliced bread\b", re.I), "pan de molde"),
    (re.compile(r"\bsandwich bread\b", re.I), "pan de molde"),
    (re.compile(r"\brye bread\b", re.I), "pan de centeno"),
    (re.compile(r"\bpita bread\b", re.I), "pan pita"),
    (re.compile(r"\bsourdough bread\b", re.I), "pan de masa madre"),
    (re.compile(r"\bwheat flour\b", re.I), "harina de trigo"),
    (re.compile(r"\bwhole wheat flour\b", re.I), "harina integral de trigo"),
    (re.compile(r"\ball[- ]purpose flour\b", re.I), "harina de trigo todo uso"),
    (re.compile(r"\bcorn flour\b", re.I), "harina de maíz"),
    (re.compile(r"\boat flour\b", re.I), "harina de avena"),
    (re.compile(r"\balmond flour\b", re.I), "harina de almendra"),
    (re.compile(r"\bwhite rice\b", re.I), "arroz blanco"),
    (re.compile(r"\bbrown rice\b", re.I), "arroz integral"),
    (re.compile(r"\bbasmati rice\b", re.I), "arroz basmati"),
    (re.compile(r"\bjasmine rice\b", re.I), "arroz jazmín"),
    (re.compile(r"\brolled oats\b", re.I), "avena en hojuelas"),
    (re.compile(r"\bsteel[- ]cut oats\b", re.I), "avena cortada"),
    (re.compile(r"\binstant oatmeal\b", re.I), "avena instantánea"),
    (re.compile(r"\bwhole wheat pasta\b", re.I), "pasta integral de trigo"),
    (re.compile(r"\bwhole wheat spaghetti\b", re.I), "espaguetis integrales"),
    (re.compile(r"\bchicken breast\b", re.I), "pechuga de pollo"),
    (re.compile(r"\bchicken thigh\b", re.I), "muslo de pollo"),
    (re.compile(r"\bchicken drumstick\b", re.I), "trutro de pollo"),
    (re.compile(r"\bchicken wing\b", re.I), "alita de pollo"),
    (re.compile(r"\bground chicken\b", re.I), "carne molida de pollo"),
    (re.compile(r"\bturkey breast\b", re.I), "pechuga de pavo"),
    (re.compile(r"\bground turkey\b", re.I), "carne molida de pavo"),
    (re.compile(r"\bground beef\b", re.I), "carne molida de vacuno"),
    (re.compile(r"\bbeef steak\b", re.I), "bife de vacuno"),
    (re.compile(r"\bbeef tenderloin\b", re.I), "filete de vacuno"),
    (re.compile(r"\bpork chop\b", re.I), "chuleta de cerdo"),
    (re.compile(r"\bpork loin\b", re.I), "lomo de cerdo"),
    (re.compile(r"\blamb chop\b", re.I), "chuleta de cordero"),
    (re.compile(r"\bcooked ham\b", re.I), "jamón cocido"),
    (re.compile(r"\bsmoked ham\b", re.I), "jamón ahumado"),
    (re.compile(r"\bturkey ham\b", re.I), "jamón de pavo"),
    (re.compile(r"\bcanned tuna\b", re.I), "atún en conserva"),
    (re.compile(r"\btuna in water\b", re.I), "atún al agua"),
    (re.compile(r"\btuna in oil\b", re.I), "atún al aceite"),
    (re.compile(r"\batlantic salmon\b", re.I), "salmón del Atlántico"),
    (re.compile(r"\bsmoked salmon\b", re.I), "salmón ahumado"),
    (re.compile(r"\bwhole egg\b", re.I), "huevo entero"),
    (re.compile(r"\begg white\b", re.I), "clara de huevo"),
    (re.compile(r"\begg yolk\b", re.I), "yema de huevo"),
    (re.compile(r"\bscrambled eggs\b", re.I), "huevos revueltos"),
    (re.compile(r"\bhard[- ]boiled egg\b", re.I), "huevo duro"),
    (re.compile(r"\bsweet potato\b", re.I), "camote"),
    (re.compile(r"\bbell pepper\b", re.I), "pimiento"),
    (re.compile(r"\bgreen bean\b", re.I), "poroto verde"),
    (re.compile(r"\bblack bean\b", re.I), "poroto negro"),
    (re.compile(r"\bkidney bean\b", re.I), "poroto rojo"),
    (re.compile(r"\bpinto bean\b", re.I), "poroto pinto"),
    (re.compile(r"\bolive oil\b", re.I), "aceite de oliva"),
    (re.compile(r"\bextra virgin olive oil\b", re.I), "aceite de oliva extra virgen"),
    (re.compile(r"\bsunflower oil\b", re.I), "aceite de maravilla"),
    (re.compile(r"\bcanola oil\b", re.I), "aceite de canola"),
    (re.compile(r"\bcoconut oil\b", re.I), "aceite de coco"),
    (re.compile(r"\bpeanut butter\b", re.I), "mantequilla de maní"),
    (re.compile(r"\balmond butter\b", re.I), "crema de almendras"),
    (re.compile(r"\balmond milk\b", re.I), "bebida de almendras"),
    (re.compile(r"\bsoy milk\b", re.I), "bebida de soya"),
    (re.compile(r"\boat milk\b", re.I), "bebida de avena"),
    (re.compile(r"\borange juice\b", re.I), "jugo de naranja"),
    (re.compile(r"\bapple juice\b", re.I), "jugo de manzana"),
    (re.compile(r"\blemon juice\b", re.I), "jugo de limón"),
    (re.compile(r"\bgreen tea\b", re.I), "té verde"),
    (re.compile(r"\bblack tea\b", re.I), "té negro"),
    (re.compile(r"\bdark chocolate\b", re.I), "chocolate amargo"),
    (re.compile(r"\bmilk chocolate\b", re.I), "chocolate con leche"),
    (re.compile(r"\bwhite chocolate\b", re.I), "chocolate blanco"),
    (re.compile(r"\btomato sauce\b", re.I), "salsa de tomate"),
    (re.compile(r"\bsoy sauce\b", re.I), "salsa de soya"),
    (re.compile(r"\bwhey protein\b", re.I), "proteína de suero"),
    (re.compile(r"\bprotein powder\b", re.I), "proteína en polvo"),
    (re.compile(r"\bprotein bar\b", re.I), "barra proteica"),
    (re.compile(r"\bwithout salt\b", re.I), "sin sal"),
    (re.compile(r"\bno salt added\b", re.I), "sin sal añadida"),
    (re.compile(r"\bunsalted\b", re.I), "sin sal"),
    (re.compile(r"\bsalted\b", re.I), "con sal"),
    (re.compile(r"\bunsweetened\b", re.I), "sin azúcar añadida"),
    (re.compile(r"\bsweetened\b", re.I), "endulzado"),
    (re.compile(r"\bsugar[- ]free\b", re.I), "sin azúcar"),
    (re.compile(r"\bno added sugar\b", re.I), "sin azúcar añadida"),
    (re.compile(r"\bzero sugar\b", re.I), "sin azúcar"),
    (re.compile(r"\bskinless\b", re.I), "sin piel"),
    (re.compile(r"\bboneless\b", re.I), "sin hueso"),
    (re.compile(r"\bmeat only\b", re.I), "solo carne"),
    (re.compile(r"\bdrained solids\b", re.I), "escurrido"),
    (re.compile(r"\bsolids and liquids\b", re.I), "en su líquido"),
    (re.compile(r"\benriched\b", re.I), "enriquecido"),
    (re.compile(r"\bunenriched\b", re.I), "sin enriquecer"),
    (re.compile(r"\bfortified\b", re.I), "fortificado"),
    (re.compile(r"\borganic\b", re.I), "orgánico"),
    (re.compile(r"\bmature seeds\b", re.I), "grano maduro"),
    (re.compile(r"\ball varieties\b", re.I), "todas las variedades"),
]

WORD_DICT: dict[str, str] = {
    "milk": "leche", "yogurt": "yogur", "yoghurt": "yogur", "cheese": "queso",
    "butter": "mantequilla", "cream": "crema", "kefir": "kéfir", "whey": "suero de leche",
    "buttermilk": "suero de mantequilla", "margarine": "margarina",
    "bread": "pan", "roll": "panecillo", "rolls": "panecillos", "bagel": "bagel",
    "flour": "harina", "dough": "masa", "rice": "arroz", "oats": "avena",
    "oatmeal": "avena", "oat": "avena", "quinoa": "quinua", "wheat": "trigo",
    "barley": "cebada", "rye": "centeno", "corn": "maíz", "pasta": "pasta",
    "spaghetti": "espaguetis", "macaroni": "macarrones", "noodles": "fideos",
    "noodle": "fideo", "cereal": "cereal", "crackers": "galletas saladas",
    "cracker": "galleta salada", "cookies": "galletas", "cookie": "galleta",
    "biscuit": "galleta", "cake": "pastel", "pastry": "pastelería",
    "beef": "vacuno", "pork": "cerdo", "lamb": "cordero", "veal": "ternera",
    "chicken": "pollo", "turkey": "pavo", "duck": "pato", "meat": "carne",
    "steak": "bife", "chop": "chuleta", "breast": "pechuga", "thigh": "muslo",
    "wing": "alita", "liver": "hígado", "ham": "jamón", "sausage": "salchicha",
    "sausages": "salchichas", "salami": "salame", "bacon": "tocino",
    "fish": "pescado", "salmon": "salmón", "tuna": "atún", "trout": "trucha",
    "cod": "bacalao", "sardine": "sardina", "sardines": "sardinas",
    "mackerel": "caballa", "hake": "merluza", "shrimp": "camarón", "crab": "cangrejo",
    "lobster": "langosta", "clam": "almeja", "clams": "almejas", "mussel": "mejillón",
    "mussels": "mejillones", "squid": "calamar", "octopus": "pulpo",
    "egg": "huevo", "eggs": "huevos",
    "lentils": "lentejas", "lentil": "lenteja", "chickpeas": "garbanzos",
    "chickpea": "garbanzo", "beans": "porotos", "bean": "poroto", "peas": "arvejas",
    "pea": "arveja", "soybeans": "soya", "soybean": "soya", "tofu": "tofu",
    "apple": "manzana", "apples": "manzanas", "banana": "plátano", "bananas": "plátanos",
    "orange": "naranja", "oranges": "naranjas", "lemon": "limón", "lime": "lima",
    "grape": "uva", "grapes": "uvas", "strawberry": "frutilla", "strawberries": "frutillas",
    "blueberry": "arándano", "blueberries": "arándanos", "raspberry": "frambuesa",
    "watermelon": "sandía", "melon": "melón", "pineapple": "piña", "peach": "durazno",
    "pear": "pera", "cherry": "cereza", "cherries": "cerezas", "plum": "ciruela",
    "avocado": "palta", "coconut": "coco", "raisins": "pasas", "dates": "dátiles",
    "tomato": "tomate", "tomatoes": "tomates", "potato": "papa", "potatoes": "papas",
    "onion": "cebolla", "onions": "cebollas", "garlic": "ajo", "carrot": "zanahoria",
    "carrots": "zanahorias", "lettuce": "lechuga", "spinach": "espinaca",
    "broccoli": "brócoli", "cauliflower": "coliflor", "cabbage": "repollo",
    "zucchini": "zapallo italiano", "pumpkin": "zapallo", "cucumber": "pepino",
    "pepper": "pimiento", "peppers": "pimientos", "eggplant": "berenjena",
    "celery": "apio", "asparagus": "espárrago", "mushroom": "champiñón",
    "mushrooms": "champiñones", "olives": "aceitunas", "almonds": "almendras",
    "almond": "almendra", "walnuts": "nueces", "walnut": "nuez",
    "peanuts": "maní", "peanut": "maní", "cashews": "anacardos",
    "pistachios": "pistachos", "hazelnuts": "avellanas", "chia": "chía",
    "flaxseed": "linaza", "seeds": "semillas", "seed": "semilla", "nuts": "frutos secos",
    "oil": "aceite", "vinegar": "vinagre", "sauce": "salsa",
    "mayonnaise": "mayonesa", "mustard": "mostaza", "honey": "miel",
    "sugar": "azúcar", "salt": "sal", "juice": "jugo", "soda": "refresco",
    "water": "agua", "coffee": "café", "tea": "té", "chocolate": "chocolate",
    "cocoa": "cacao", "candy": "caramelo", "jam": "mermelada",
    "soup": "sopa", "broth": "caldo", "salad": "ensalada", "pizza": "pizza",
    "sandwich": "sándwich", "chips": "papas fritas", "popcorn": "palomitas",
    "snacks": "snacks", "snack": "snack", "supplement": "suplemento",
    "protein": "proteína", "powder": "en polvo",
    "raw": "crudo", "cooked": "cocido", "boiled": "hervido", "steamed": "al vapor",
    "baked": "horneado", "grilled": "a la parrilla", "roasted": "asado",
    "toasted": "tostado", "fried": "frito", "dried": "deshidratado", "dry": "seco",
    "frozen": "congelado", "canned": "en conserva", "drained": "escurrido",
    "smoked": "ahumado", "pickled": "encurtido", "fermented": "fermentado",
    "sprouted": "germinado", "fresh": "fresco", "whole": "entero",
    "white": "blanco", "brown": "integral", "black": "negro", "red": "rojo",
    "green": "verde", "yellow": "amarillo", "sweet": "dulce", "plain": "natural",
    "low": "bajo", "reduced": "reducido", "fat": "grasa", "free": "libre",
    "light": "light", "zero": "zero", "ground": "molido", "sliced": "rebanado",
    "shredded": "rallado", "grated": "rallado", "chopped": "picado",
    "lean": "magro", "with": "con", "without": "sin", "and": "y", "or": "o",
    "in": "en", "of": "de", "the": "",
    "lait": "leche", "entier": "entera", "ecreme": "descremada", "yaourt": "yogur",
    "fromage": "queso", "pain": "pan", "complet": "integral", "poulet": "pollo",
    "boeuf": "vacuno", "porc": "cerdo", "thon": "atún", "saumon": "salmón",
    "oeuf": "huevo", "oeufs": "huevos", "pomme": "manzana", "huile": "aceite",
    "beurre": "mantequilla", "jus": "jugo", "sucre": "azúcar", "sel": "sal",
    "sans": "sin", "avec": "con", "et": "y",
}

RESIDUAL_ENGLISH_RE = re.compile(
    r"\b(chicken|beef|pork|lamb|turkey|fish|salmon|tuna|shrimp|cheese|milk|yogurt|bread|flour|rice|oats|beans|lentils|chickpeas|apple|banana|orange|tomato|potato|onion|carrot|lettuce|spinach|oil|butter|juice|sugar|salt|raw|cooked|boiled|steamed|baked|grilled|roasted|fried|frozen|canned|drained|smoked|dried|whole|sliced|fresh|lean|skinless|boneless|unsalted|unsweetened|fat|ground|breast|thigh|brisket|loin|rib|fillet|steak|chop|roast|glaze|artisanal|flavor|flavoured|flavored|seasoned|spiced|dressing|syrup|cracker|biscuit|pie|cake|bun|roll|soup|salad|spread|water|tea|coffee|sweet|spicy|mild|made|from|for|the|with|without|and|or)\b",
    re.I,
)

USDA_NUTRIENT_SPECS: list[tuple[str, str, tuple[int, ...], tuple[str, ...], str]] = [
    ("calories", "macro", (1008, 1062, 2047, 2048), ("energy",), "kcal"),
    ("protein", "macro", (1003,), ("protein",), "g"),
    ("carbohydrates", "macro", (1005,), ("carbohydrate, by difference",), "g"),
    ("fat", "macro", (1004,), ("total lipid (fat)",), "g"),
    ("saturatedFat", "macro", (1258,), ("fatty acids, total saturated",), "g"),
    ("monounsaturatedFat", "macro", (1292,), ("fatty acids, total monounsaturated",), "g"),
    ("polyunsaturatedFat", "macro", (1293,), ("fatty acids, total polyunsaturated",), "g"),
    ("fiber", "macro", (1079,), ("fiber, total dietary",), "g"),
    ("sugars", "macro", (2000, 1063), ("sugars, total", "total sugars"), "g"),
    ("cholesterol", "macro", (1253,), ("cholesterol",), "mg"),
    ("sodium", "micro", (1093,), ("sodium, na",), "mg"),
    ("potassium", "micro", (1092,), ("potassium, k",), "mg"),
    ("calcium", "micro", (1087,), ("calcium, ca",), "mg"),
    ("iron", "micro", (1089,), ("iron, fe",), "mg"),
    ("magnesium", "micro", (1090,), ("magnesium, mg",), "mg"),
    ("zinc", "micro", (1095,), ("zinc, zn",), "mg"),
    ("phosphorus", "micro", (1091,), ("phosphorus, p",), "mg"),
    ("copper", "micro", (1098,), ("copper, cu",), "mg"),
    ("manganese", "micro", (1101,), ("manganese, mn",), "mg"),
    ("selenium", "micro", (1103,), ("selenium, se",), "ug"),
    ("vitaminA", "micro", (1106,), ("vitamin a, rae",), "ug"),
    ("vitaminC", "micro", (1162,), ("vitamin c, total ascorbic acid",), "mg"),
    ("vitaminD", "micro", (1114,), ("vitamin d (d2 + d3)",), "ug"),
    ("vitaminE", "micro", (1109,), ("vitamin e (alpha-tocopherol)",), "mg"),
    ("vitaminK", "micro", (1185,), ("vitamin k (phylloquinone)",), "ug"),
    ("vitaminB1", "micro", (1165,), ("thiamin",), "mg"),
    ("vitaminB2", "micro", (1166,), ("riboflavin",), "mg"),
    ("vitaminB3", "micro", (1167,), ("niacin",), "mg"),
    ("vitaminB5", "micro", (1170,), ("pantothenic acid",), "mg"),
    ("vitaminB6", "micro", (1175,), ("vitamin b-6",), "mg"),
    ("vitaminB9", "micro", (1190, 1177), ("folate, dfe", "folate, total"), "ug"),
    ("vitaminB12", "micro", (1178,), ("vitamin b-12",), "ug"),
    ("choline", "micro", (1180,), ("choline, total",), "mg"),
]


def normalize_ascii(text: str | None) -> str:
    if not text:
        return ""
    nfkd = unicodedata.normalize("NFKD", text.lower())
    stripped = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", stripped).strip()


def classify_food(
    description: str,
    raw_category: str = "",
    categories_tags: list[str] | None = None,
    is_branded: bool = False,
) -> tuple[str, str, str, bool, str | None]:
    desc = normalize_ascii(description)
    raw_cat = normalize_ascii(raw_category)
    tags = normalize_ascii(" ".join(categories_tags or []))
    combined = f"{desc} {raw_cat} {tags}".strip()

    if len(desc) < 2:
        return ("comidas_preparadas", "general", "branded" if is_branded else "generic", False, "empty_description")
    if NON_FOOD_RE.search(combined):
        return ("comidas_preparadas", "no_alimentario", "branded" if is_branded else "generic", False, "non_food_item")
    if RECIPE_RE.search(desc):
        return ("comidas_preparadas", "receta", "prepared_food", True, None)

    default_type = "branded" if is_branded else "generic"

    if (
        re.search(r"\b(soda|cola|soft drink|carbonated|gaseosa|refresco|energy drink|isotonic|tonic|lemonade|iced tea|te helado|beverage|drink|diet-sodas)\b", combined)
        and ZERO_LIGHT_RE.search(combined)
        and not re.search(r"\b(milk|leche|yogurt|yogur)\b", desc)
    ):
        return ("bebidas_sin_azucar", "bebida_sin_azucar", default_type, False, None)

    if re.search(r"\b(whey protein|proteina whey|whey en polvo|casein protein|protein powder|proteina en polvo|isolate|creatine|creatina|bcaa|amino acid|multivitamin|dietary supplement|suplemento|meal replacement|collagen|colageno|spirulina|protein bar|barra proteica|dietary-supplements|protein-powders|protein-supplements|nutritional-supplements)\b", combined):
        return ("suplementos", "proteina" if ("protein" in desc or "proteina" in desc) else "suplemento_nutricional", default_type, False, None)

    if re.search(r"\b(pizza|hamburger|burger|hamburguesa|cheeseburger|sandwich|burrito|taco|quesadilla|empanada|casserole|stew|guiso|cazuela|paella|risotto|soup|sopa|pot pie|entree|ready meal|plato preparado)\b", desc):
        return ("comidas_preparadas", "sin_clasificar", "branded" if is_branded else "generic", False, None)

    if re.search(r"\b(cheese|queso|quesillo|cheddar|mozzarella|parmesan|parmesano|feta|gouda|brie|camembert|ricotta|cottage cheese|roquefort|manchego|provolone|emmental|gruyere|chanco|gauda|mascarpone|cream cheese|queso crema|queso fresco)\b", combined):
        sub = "queso_fresco_blando" if re.search(r"\b(fresco|quesillo|ricotta|cottage|crema|mascarpone|mozzarella)\b", combined) else (
            "queso_maduro_curado" if re.search(r"\b(parmesan|parmesano|manchego|aged|curado|maduro|cheddar|gruyere)\b", combined) else "queso"
        )
        return ("quesos", sub, default_type, False, None)

    if re.search(r"\b(almond milk|soy milk|oat milk|coconut milk beverage|rice milk|bebida vegetal|leche de almendra|leche de soya|leche de soja|leche de avena|bebida de almendra|bebida de avena|bebida de soja|plant milk|coffee|espresso|cappuccino|latte|cafe|tea|te verde|te negro|matcha|yerba mate|mate|chamomile|manzanilla|infusion|herbal tea|plant-milks|coffees|teas)\b", combined):
        sub = "bebida_vegetal" if re.search(r"\b(milk|bebida|soy|soya|soja|almond|almendra|oat|avena|rice|arroz)\b", combined) else ("te_infusion" if ("tea" in combined or "mate" in combined) else "cafe")
        return ("cafe_te_vegetales", sub, default_type, False, None)

    if re.search(r"\b(egg|eggs|huevo|huevos|egg white|clara de huevo|egg yolk|yema|omelet|omelette|en:eggs)\b", f"{desc} {tags}"):
        return ("huevos", "huevo", default_type, False, None)

    if re.search(r"\b(milk|leche|yogurt|yoghurt|yogur|kefir|buttermilk|whey|cream|crema|nata|condensed milk|evaporated milk|dulce de leche|dairy|lacteo|skyr|dairies|milks|yogurts)\b", combined):
        sub = "yogur" if re.search(r"\b(yogurt|yoghurt|yogur|kefir|skyr)\b", combined) else ("leche" if re.search(r"\b(milk|leche)\b", combined) else "lacteo")
        return ("lacteos", sub, default_type, False, None)

    if re.search(r"\b(bread|pan|baguette|hallulla|marraqueta|pita|ciabatta|sourdough|masa madre|bagel|brioche|rye bread|whole wheat bread|toast|tostada|tortilla de trigo|arepa)\b", combined) and not re.search(r"\b(breadcrumbs|pan rallado|gingerbread|banana bread|panettone)\b", combined):
        return ("panes", "pan", default_type, False, None)

    if re.search(r"\b(flour|harina|dough|masa|yeast|levadura|pastry|croissant|muffin|donut|doughnut|cake|pastel|torta|pie crust|empanada|focaccia|bakery|panaderia|cracker|breadcrumbs|pan rallado|cornmeal|maicena|cornstarch|starch|almidon|baked products)\b", combined):
        is_flour = "flour" in desc or "harina" in desc
        return ("harinas_panaderia", "harina" if is_flour else "panaderia_masas", "branded" if is_branded else ("ingredient" if is_flour else default_type), False, None)

    if re.search(r"\b(pasta|spaghetti|espagueti|macaroni|macarrones|fideo|noodle|noodles|penne|fusilli|ravioli|lasagna|lasana|gnocchi|noqui|tallarines|fetuccini|fettuccine|vermicelli|ramen|udon|couscous|cuscus)\b", f"{desc} {tags}"):
        return ("pastas", "pasta", default_type, False, None)

    if re.search(r"\b(rice|arroz|oat|oats|oatmeal|avena|quinoa|quinua|wheat|trigo|barley|cebada|rye|centeno|corn|maiz|choclo|millet|mijo|buckwheat|amaranth|sorghum|cereal|granola|muesli|corn flakes|polenta|semolina|semola|bulgur|breakfast cereals|cereal grains)\b", combined):
        sub = "arroz" if re.search(r"\b(rice|arroz)\b", combined) else ("avena" if re.search(r"\b(oat|avena)\b", combined) else "cereal_grano")
        return ("cereales_granos", sub, default_type, False, None)

    if re.search(r"\b(ham|jamon|salami|salame|chorizo|longaniza|sausage|salchicha|vienesa|frankfurter|hot dog|bacon|tocino|panceta|mortadella|mortadela|prosciutto|pepperoni|bologna|pastrami|pate|morcilla|cecina|fiambre|sausages and luncheon meats|processed-meats)\b", combined):
        return ("embutidos", "embutido", default_type, False, None)

    if re.search(r"\b(fish|pescado|salmon|tuna|atun|trout|trucha|cod|bacalao|sardine|sardina|mackerel|caballa|hake|merluza|tilapia|halibut|anchovy|herring|seafood|marisco|shrimp|prawn|camaron|gamba|crab|cangrejo|lobster|langosta|clam|almeja|mussel|mejillon|oyster|ostra|squid|calamar|octopus|pulpo|finfish and shellfish)\b", combined):
        sub = "marisco" if re.search(r"\b(shrimp|camaron|crab|clam|mussel|squid|octopus|marisco|shellfish)\b", combined) else "pescado"
        return ("pescados_mariscos", sub, default_type, False, None)

    if re.search(r"\b(chicken|pollo|turkey|pavo|duck|pato|goose|quail|poultry|ave|pechuga|muslo|trutro|alita|wing|thigh|breast|drumstick)\b", combined):
        return ("aves", "pavo" if ("turkey" in desc or "pavo" in desc) else "pollo", default_type, False, None)

    if re.search(r"\b(beef|vacuno|res|ternera|veal|steak|bife|lomo|filete|ground beef|pork|cerdo|chancho|chuleta|costilla|lamb|cordero|mutton|goat|venison|rabbit|conejo|bison|liver|higado|meat|carne|beef products|pork products)\b", combined):
        sub = "vacuno" if re.search(r"\b(beef|vacuno|res|ternera|veal)\b", combined) else ("cerdo" if re.search(r"\b(pork|cerdo)\b", combined) else "carne")
        return ("carnes", sub, default_type, False, None)

    if re.search(r"\b(lentil|lenteja|chickpea|garbanzo|bean|beans|poroto|frijol|alubia|judia|habichuela|soybean|soya|soja|edamame|tofu|tempeh|broad bean|fava|haba|lupin|lupino|altramuz|pea|peas|arveja|guisante|hummus|legumes and legume products)\b", combined):
        return ("legumbres", "legumbre", default_type, False, None)

    if re.search(r"\b(almond|almendra|walnut|nuez|peanut|mani|cacahuete|cashew|anacardo|pistachio|pistacho|hazelnut|avellana|pecan|macadamia|chia|flax|linaza|lino|sunflower seed|pumpkin seed|sesame|sesamo|nut and seed products|nut butter|tahini)\b", combined):
        return ("frutos_secos_semillas", "frutos_secos_y_semillas", default_type, False, None)

    if re.search(r"\b(olive oil|aceite de oliva|sunflower oil|canola oil|vegetable oil|coconut oil|oil|aceite|butter|mantequilla|manteca|margarine|margarina|lard|ghee|fats and oils)\b", combined):
        return ("aceites_grasas", "aceite" if ("oil" in desc or "aceite" in desc) else "mantequilla_grasa", "branded" if is_branded else "ingredient", False, None)

    if re.search(r"\b(juice|jugo|zumo|nectar|smoothie|fruit-juices)\b", combined):
        return ("jugos", "jugo", default_type, False, None)

    if re.search(r"\b(soda|cola|soft drink|carbonated beverage|gaseosa|refresco|energy drink|isotonic|sodas)\b", combined):
        return ("refrescos", "gaseosa", default_type, False, None)

    if re.search(r"\b(sauce|salsa|ketchup|mayonnaise|mayonesa|mustard|mostaza|vinegar|vinagre|soy sauce|dressing|aderezo|pesto|tomato paste|spice|especia|oregano|basil|cumin|paprika|cinnamon|pepper|turmeric|curry|salt|sal|bouillon|caldo|seasoning|spices and herbs|soups, sauces, and gravies)\b", combined):
        return ("salsas_condimentos", "salsa_o_condimento", "branded" if is_branded else "ingredient", False, None)

    if re.search(r"\b(chocolate|cocoa|cacao|candy|caramelo|dulce|cookie|galleta|biscuit|wafer|brownie|ice cream|helado|honey|miel|jam|mermelada|syrup|jarabe|sugar|azucar|chips|popcorn|palomitas|pretzel|snack|snacks|sweets)\b", combined):
        return ("dulces_snacks", "dulce_o_snack", default_type, False, None)

    if re.search(r"\b(frozen meal|frozen dinner|frozen vegetables?|canned vegetables?|congelado|congelados|canned|en conserva|enlatado|pickles|encurtido|olives|aceitunas|frozen-foods|canned-foods)\b", combined):
        return ("congelados_conservas", "congelado_o_conserva", default_type, False, None)

    if re.search(r"\b(apple|manzana|banana|platano|orange|naranja|mandarin|lemon|limon|lime|grape|uva|strawberry|frutilla|fresa|blueberry|arandano|raspberry|watermelon|sandia|melon|pineapple|pina|mango|papaya|peach|durazno|plum|ciruela|pear|pera|cherry|cereza|kiwi|avocado|palta|aguacate|coconut|coco|raisin|date|fruits and fruit juices|fruits)\b", combined):
        return ("frutas", "fruta", default_type, False, None)

    if re.search(r"\b(tomato|tomate|potato|papa|patata|sweet potato|camote|onion|cebolla|garlic|ajo|carrot|zanahoria|lettuce|lechuga|spinach|espinaca|broccoli|brocoli|cauliflower|coliflor|cabbage|repollo|zucchini|pumpkin|zapallo|cucumber|pepino|pimiento|eggplant|berenjena|celery|apio|asparagus|mushroom|champinon|artichoke|chard|kale|vegetables and vegetable products|vegetables)\b", combined):
        return ("verduras", "verdura", default_type, False, None)

    return ("comidas_preparadas", "plato_preparado", "branded" if is_branded else "prepared_food", False, None)


def extract_preparation_state(text: str, category: str, is_branded: bool = False) -> str:
    norm = text.lower()
    if re.search(r"\b(canned|tinned|en conserva)\b", norm) and re.search(r"\b(drained|solids|escurrido)\b", norm):
        return "canned_drained"
    if re.search(r"\b(canned|tinned|en conserva|in water|in oil|in brine)\b", norm):
        return "canned_liquid"
    if re.search(r"\b(frozen|congelad)\b", norm):
        return "frozen"
    if re.search(r"\b(sprouted|germinad)\b", norm):
        return "sprouted_raw"
    if re.search(r"\b(fermented|fermentad|kefir|kimchi|sauerkraut)\b", norm):
        return "fermented"
    if re.search(r"\b(pickled|encurtid|in vinegar)\b", norm):
        return "pickled"
    if re.search(r"\b(smoked|ahumad)\b", norm):
        return "smoked"
    if re.search(r"\b(steamed|al vapor)\b", norm):
        return "steamed"
    if re.search(r"\b(boiled|hervid)\b", norm):
        return "boiled"
    if re.search(r"\b(baked|hornead)\b", norm):
        return "baked"
    if re.search(r"\b(grilled|broiled|parrilla|plancha)\b", norm):
        return "grilled"
    if re.search(r"\b(roasted|toasted|asado|tostad)\b", norm):
        return "roasted"
    if re.search(r"\b(fried|sauteed|frito|saltead)\b", norm):
        return "fried"
    if re.search(r"\b(dried|dehydrated|deshidratad|powder|en polvo)\b", norm):
        return "dried"
    if re.search(r"\b(cooked|cocid|cocinad|reheated)\b", norm):
        return "cooked"
    if category in ("legumbres", "cereales_granos") and re.search(r"\b(dry|uncooked|mature seeds, raw|seco|seca)\b", norm):
        return "dry_raw"
    if re.search(r"\b(raw|fresh|uncooked|crud|fresc)\b", norm):
        return "raw"
    if re.search(r"\b(prepared|ready-to-eat|ready to eat|preparad)\b", norm):
        return "prepared"
    return "prepared" if is_branded else "unknown"


def translate_food_name(
    original_name: str,
    category: str,
    brand_name: str | None = None,
    is_branded: bool = False,
    lang_hint: str | None = None,
) -> tuple[str, str, str, str, str]:
    raw = original_name.strip()
    state = extract_preparation_state(raw, category, is_branded)
    prep_label = PREPARATION_LABELS[state]
    lower = raw.lower()

    has_spanish = bool(re.search(r"[áéíóúüñ]", lower)) or bool(
        re.search(r"\b(leche|queso|yogur|pan|arroz|avena|carne|pollo|pavo|pescado|atun|huevo|lenteja|garbanzo|poroto|fruta|verdura|aceite|mantequilla|jugo|gaseosa|refresco|cafe|chocolate|galleta|salsa|suplemento|crudo|cocido|hervido|asado|frito|congelado|conserva|integral|entera|descremada)\b", lower)
    )

    if (lang_hint == "es" or has_spanish) and not RESIDUAL_ENGLISH_RE.search(lower):
        clean = re.sub(r"\s+", " ", raw).strip()
        return (clean[:1].upper() + clean[1:], state, prep_label, lang_hint or "es", "verified")

    working = raw
    for pat, repl in PHRASE_REPLACEMENTS:
        working = pat.sub(repl, working)

    brand_lower = (brand_name or "").lower().strip()
    parts = re.split(r"(\s+|,|;|\(|\)|/|-)", working)
    out_parts: list[str] = []
    for tok in parts:
        clean = tok.lower().strip()
        if not clean or re.fullmatch(r"[\s,;()/ -]+", tok):
            out_parts.append(tok)
            continue
        if brand_lower and clean in brand_lower:
            out_parts.append(tok)
            continue
        out_parts.append(WORD_DICT.get(clean, tok))

    working = "".join(out_parts)
    working = re.sub(r"\s+", " ", working)
    working = re.sub(r"\s*,\s*", ", ", working).strip(" ,")
    if not working:
        working = raw
    final_name = working[:1].upper() + working[1:]

    if is_branded and brand_name and brand_name.strip():
        if brand_name.strip().lower() not in final_name.lower():
            final_name = f"{final_name} ({brand_name.strip()})"

    without_brand = final_name
    if brand_name and brand_name.strip():
        without_brand = re.sub(re.escape(brand_name.strip()), "", final_name, flags=re.I)

    status = "untranslated" if RESIDUAL_ENGLISH_RE.search(without_brand) else "translated"
    return (final_name, state, prep_label, lang_hint or "en", status)


def _clean_num(val: Any) -> float | None:
    if isinstance(val, bool) or val is None:
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    if num < 0 or num != num:
        return None
    return round(num, 3)


def _convert_unit(val: float, from_unit: str, target_unit: str) -> float | None:
    u = from_unit.strip().lower()
    if target_unit == "kcal":
        if u in ("kcal", ""):
            return val
        if u == "kj":
            return round(val / 4.184, 2)
        return None
    if target_unit == "g":
        if u in ("g", ""):
            return val
        if u == "mg":
            return val / 1000.0
        if u in ("ug", "µg", "mcg"):
            return val / 1_000_000.0
        return None
    if target_unit == "mg":
        if u in ("mg", ""):
            return val
        if u == "g":
            return val * 1000.0
        if u in ("ug", "µg", "mcg"):
            return val / 1000.0
        return None
    if target_unit == "ug":
        if u in ("ug", "µg", "mcg", ""):
            return val
        if u == "mg":
            return val * 1000.0
        if u == "g":
            return val * 1_000_000.0
        return None
    return None


def extract_usda_nutrition(food_nutrients: list[dict[str, Any]] | None) -> tuple[dict[str, float | None], dict[str, float]]:
    macros: dict[str, float | None] = {
        "calories": None, "protein": None, "carbohydrates": None, "fat": None,
        "saturatedFat": None, "monounsaturatedFat": None, "polyunsaturatedFat": None,
        "fiber": None, "sugars": None, "cholesterol": None, "salt": None,
    }
    micros: dict[str, float] = {}
    if not food_nutrients:
        return macros, micros

    by_id: dict[int, tuple[float, str]] = {}
    by_name: list[tuple[str, float, str]] = []
    for raw in food_nutrients:
        if not isinstance(raw, dict):
            continue
        nested = raw.get("nutrient") if isinstance(raw.get("nutrient"), dict) else {}
        val = _clean_num(raw.get("amount") if raw.get("amount") is not None else raw.get("value"))
        if val is None:
            continue
        unit = str(raw.get("unitName") or nested.get("unitName") or "")
        nid = raw.get("nutrientId") if raw.get("nutrientId") is not None else nested.get("id")
        if nid is not None:
            try:
                by_id.setdefault(int(nid), (val, unit))
            except (TypeError, ValueError):
                pass
        nname = str(raw.get("nutrientName") or nested.get("name") or "").lower()
        if nname:
            by_name.append((nname, val, unit))

    for key, target, ids, names, target_unit in USDA_NUTRIENT_SPECS:
        matched: float | None = None
        for cid in ids:
            if cid in by_id:
                v, u = by_id[cid]
                conv = _convert_unit(v, u, target_unit)
                if conv is not None:
                    matched = round(conv, 3)
                    break
        if matched is None:
            for nname, v, u in by_name:
                if any(nname == pat or nname.startswith(pat) for pat in names):
                    conv = _convert_unit(v, u, target_unit)
                    if conv is not None:
                        matched = round(conv, 3)
                        break
        if matched is not None:
            if target == "macro":
                macros[key] = matched
            else:
                micros[key] = matched

    return macros, micros


def extract_off_nutrition(nutriments: dict[str, Any] | None) -> tuple[dict[str, float | None], dict[str, float]]:
    macros: dict[str, float | None] = {
        "calories": None, "protein": None, "carbohydrates": None, "fat": None,
        "saturatedFat": None, "monounsaturatedFat": None, "polyunsaturatedFat": None,
        "fiber": None, "sugars": None, "cholesterol": None, "salt": None,
    }
    micros: dict[str, float] = {}
    if not isinstance(nutriments, dict):
        return macros, micros

    def g100(k: str) -> float | None:
        return _clean_num(nutriments.get(f"{k}_100g"))

    kcal = g100("energy-kcal")
    kj = g100("energy-kj") if g100("energy-kj") is not None else g100("energy")
    macros["calories"] = kcal if kcal is not None else (round(kj / 4.184, 2) if kj is not None else None)
    macros["protein"] = g100("proteins")
    macros["carbohydrates"] = g100("carbohydrates")
    macros["fat"] = g100("fat")
    macros["saturatedFat"] = g100("saturated-fat")
    macros["monounsaturatedFat"] = g100("monounsaturated-fat")
    macros["polyunsaturatedFat"] = g100("polyunsaturated-fat")
    macros["fiber"] = g100("fiber")
    macros["sugars"] = g100("sugars")
    macros["salt"] = g100("salt")

    chol = g100("cholesterol")
    if chol is not None:
        cunit = str(nutriments.get("cholesterol_unit") or "g").lower()
        macros["cholesterol"] = chol if cunit == "mg" else round(chol * 1000.0, 2)

    off_micro_map = [
        ("sodium", "sodium", "mg"), ("potassium", "potassium", "mg"),
        ("calcium", "calcium", "mg"), ("iron", "iron", "mg"),
        ("magnesium", "magnesium", "mg"), ("zinc", "zinc", "mg"),
        ("phosphorus", "phosphorus", "mg"), ("copper", "copper", "mg"),
        ("manganese", "manganese", "mg"), ("selenium", "selenium", "ug"),
        ("vitamin-a", "vitaminA", "ug"), ("vitamin-c", "vitaminC", "mg"),
        ("vitamin-d", "vitaminD", "ug"), ("vitamin-e", "vitaminE", "mg"),
        ("vitamin-k", "vitaminK", "ug"), ("vitamin-b1", "vitaminB1", "mg"),
        ("vitamin-b2", "vitaminB2", "mg"), ("vitamin-pp", "vitaminB3", "mg"),
        ("pantothenic-acid", "vitaminB5", "mg"), ("vitamin-b6", "vitaminB6", "mg"),
        ("vitamin-b9", "vitaminB9", "ug"), ("vitamin-b12", "vitaminB12", "ug"),
    ]
    for off_k, out_k, unit in off_micro_map:
        v = g100(off_k)
        if v is None:
            continue
        micros[out_k] = round(v * 1000.0, 3) if unit == "mg" else round(v * 1_000_000.0, 3)

    return macros, micros


def assess_quality(macros: dict[str, float | None], micros: dict[str, float], dataset: str) -> tuple[bool, str | None, int, str, int, list[str]]:
    if all(macros.get(k) is None for k in ("calories", "protein", "carbohydrates", "fat")):
        return (False, "missing_all_core_nutrients", 0, "minimal", 0, ["empty_nutrition"])
    if macros["calories"] is not None and macros["calories"] > 950:
        return (False, "implausible_calories_over_950", 0, "minimal", 0, ["outlier_calories"])
    for k in ("protein", "carbohydrates", "fat", "fiber", "sugars"):
        v = macros.get(k)
        if v is not None and v > 100:
            return (False, f"implausible_{k}_over_100g", 0, "minimal", 0, [f"outlier_{k}"])
    macro_sum = sum(macros.get(k) or 0.0 for k in ("protein", "carbohydrates", "fat"))
    if macro_sum > 110:
        return (False, "implausible_macro_sum_over_110g", 0, "minimal", 0, ["outlier_macro_sum"])

    flags: list[str] = []
    score = 0
    for k, pts in (("calories", 15), ("protein", 10), ("carbohydrates", 10), ("fat", 10)):
        if macros.get(k) is not None:
            score += pts
        else:
            flags.append(f"missing_{k}")
    for k in ("fiber", "sugars", "saturatedFat"):
        if macros.get(k) is not None:
            score += 5
    score = min(100, score + min(40, len(micros) * 2))

    level = (
        "complete" if score >= 85
        else "high" if score >= 65
        else "medium" if score >= 45
        else "basic" if score >= 25
        else "minimal"
    )
    trust = {
        "local_curated": 95,
        "foundation": 95,
        "sr_legacy": 92,
        "fndds": 88,
        "branded": 72,
        "openfoodfacts": 68,
    }.get(dataset, 70)
    quality = min(100, round(trust * 0.65 + score * 0.35))
    return (True, None, score, level, quality, flags)


class LocalCheckpointDB:
    """Base SQLite local para reanudación, deduplicación global y bitácoras sin consumir RAM."""

    def __init__(self, db_path: Path):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(db_path))
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("""
            CREATE TABLE IF NOT EXISTS checkpoints (
                source TEXT NOT NULL,
                dataset TEXT NOT NULL,
                partition_key TEXT NOT NULL,
                cursor_pos INTEGER NOT NULL DEFAULT 0,
                completed INTEGER NOT NULL DEFAULT 0,
                processed INTEGER NOT NULL DEFAULT 0,
                imported INTEGER NOT NULL DEFAULT 0,
                duplicates INTEGER NOT NULL DEFAULT 0,
                discarded INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (source, dataset, partition_key)
            )
        """)
        self.conn.execute("""
            CREATE TABLE IF NOT EXISTS seen_foods (
                id TEXT PRIMARY KEY,
                canonical_key TEXT,
                fdc_id INTEGER,
                barcode TEXT,
                semantic_key TEXT NOT NULL,
                dataset TEXT NOT NULL,
                completeness_score INTEGER NOT NULL,
                calories REAL,
                protein REAL,
                carbs REAL,
                fat REAL
            )
        """)
        cols = {r[1] for r in self.conn.execute("PRAGMA table_info(seen_foods)").fetchall()}
        if "canonical_key" not in cols:
            self.conn.execute("ALTER TABLE seen_foods ADD COLUMN canonical_key TEXT")
        if "fdc_id" not in cols:
            self.conn.execute("ALTER TABLE seen_foods ADD COLUMN fdc_id INTEGER")
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_seen_canonical ON seen_foods(canonical_key)")
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_seen_fdc ON seen_foods(fdc_id)")
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_seen_barcode ON seen_foods(barcode)")
        self.conn.execute("CREATE INDEX IF NOT EXISTS idx_seen_semantic ON seen_foods(semantic_key)")
        self.conn.commit()

    def get_cursor(self, source: str, dataset: str, partition_key: str) -> tuple[int, bool]:
        row = self.conn.execute(
            "SELECT cursor_pos, completed FROM checkpoints WHERE source=? AND dataset=? AND partition_key=?",
            (source, dataset, partition_key),
        ).fetchone()
        if not row:
            return (0, False)
        return (int(row[0]), bool(row[1]))

    def save_checkpoint(
        self,
        source: str,
        dataset: str,
        partition_key: str,
        cursor_pos: int,
        completed: bool,
        processed: int,
        imported: int,
        duplicates: int,
        discarded: int,
    ) -> None:
        now = datetime.now(timezone.utc).isoformat()
        self.conn.execute(
            """
            INSERT INTO checkpoints (source, dataset, partition_key, cursor_pos, completed, processed, imported, duplicates, discarded, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(source, dataset, partition_key) DO UPDATE SET
              cursor_pos=excluded.cursor_pos,
              completed=excluded.completed,
              processed=excluded.processed,
              imported=excluded.imported,
              duplicates=excluded.duplicates,
              discarded=excluded.discarded,
              updated_at=excluded.updated_at
            """,
            (source, dataset, partition_key, cursor_pos, 1 if completed else 0, processed, imported, duplicates, discarded, now),
        )
        self.conn.commit()

    def check_and_register(self, row: dict[str, Any]) -> bool:
        """Retorna True si debe aceptarse (nuevo o mayor prioridad), False si es duplicado inferior."""
        fid = row["id"]
        canonical_key = row.get("canonical_key")
        fdc_id = row.get("fdc_id")
        barcode = row.get("barcode")
        brand = normalize_ascii(row.get("brand_name")) if row.get("is_branded") else "generic"
        semantic_key = f"{row['category']}|{normalize_ascii(row['name_es'])}|{row['preparation_state']}|{brand}"
        priority = DATASET_PRIORITY.get(row["dataset"], 50) * 1000 + int(row["completeness_score"])

        existing = self.conn.execute(
            "SELECT id, dataset, completeness_score, calories, protein, carbs, fat FROM seen_foods WHERE id=?",
            (fid,),
        ).fetchone()
        if existing:
            ex_pri = DATASET_PRIORITY.get(existing[1], 50) * 1000 + int(existing[2])
            if priority <= ex_pri:
                return False

        if canonical_key:
            c_match = self.conn.execute(
                "SELECT id, dataset, completeness_score FROM seen_foods WHERE canonical_key=?",
                (canonical_key,),
            ).fetchone()
            if c_match and c_match[0] != fid:
                c_pri = DATASET_PRIORITY.get(c_match[1], 50) * 1000 + int(c_match[2])
                if priority <= c_pri:
                    return False

        if fdc_id is not None and int(fdc_id) > 0:
            f_matches = self.conn.execute(
                "SELECT id, dataset, completeness_score FROM seen_foods WHERE fdc_id=?",
                (int(fdc_id),),
            ).fetchall()
            for f_match in f_matches:
                if f_match[0] == fid:
                    continue
                # Las 57 legumbres curadas pueden compartir un mismo fdc_id entre variedades locales;
                # solo bloqueamos fuentes externas (ej. USDA) contra filas ya registradas por ese fdc_id.
                if row["dataset"] == "local_curated" and f_match[1] == "local_curated":
                    continue
                f_pri = DATASET_PRIORITY.get(f_match[1], 50) * 1000 + int(f_match[2])
                if priority <= f_pri:
                    return False

        if barcode:
            b_match = self.conn.execute(
                "SELECT id, dataset, completeness_score FROM seen_foods WHERE barcode=? AND semantic_key LIKE ?",
                (barcode, f"%|%|{row['preparation_state']}|%"),
            ).fetchone()
            if b_match and b_match[0] != fid:
                b_pri = DATASET_PRIORITY.get(b_match[1], 50) * 1000 + int(b_match[2])
                if priority <= b_pri:
                    return False

        sem_rows = self.conn.execute(
            "SELECT id, dataset, completeness_score, calories, protein, carbs, fat FROM seen_foods WHERE semantic_key=?",
            (semantic_key,),
        ).fetchall()
        for sr in sem_rows:
            if sr[0] == fid:
                continue
            compatible = True
            ex_cal, ex_p, ex_c, ex_f = sr[3], sr[4], sr[5], sr[6]
            if row["calories"] is not None and ex_cal is not None:
                diff = abs(row["calories"] - ex_cal)
                if diff > 25 and diff / max(row["calories"], ex_cal, 1.0) > 0.15:
                    compatible = False
            for val_new, val_old in ((row["protein"], ex_p), (row["carbohydrates"], ex_c), (row["fat"], ex_f)):
                if val_new is not None and val_old is not None and abs(val_new - val_old) > 3.0:
                    compatible = False
            if compatible:
                s_pri = DATASET_PRIORITY.get(sr[1], 50) * 1000 + int(sr[2])
                if priority <= s_pri:
                    return False

        self.conn.execute(
            """
            INSERT INTO seen_foods (id, canonical_key, fdc_id, barcode, semantic_key, dataset, completeness_score, calories, protein, carbs, fat)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              canonical_key=excluded.canonical_key,
              fdc_id=excluded.fdc_id,
              barcode=excluded.barcode,
              semantic_key=excluded.semantic_key,
              dataset=excluded.dataset,
              completeness_score=excluded.completeness_score,
              calories=excluded.calories,
              protein=excluded.protein,
              carbs=excluded.carbs,
              fat=excluded.fat
            """,
            (
                fid, canonical_key, int(fdc_id) if fdc_id else None,
                barcode, semantic_key, row["dataset"], int(row["completeness_score"]),
                row["calories"], row["protein"], row["carbohydrates"], row["fat"],
            ),
        )
        return True

    def close(self) -> None:
        self.conn.commit()
        self.conn.close()


def api_page_checkpoint(page: int, fetched_count: int, processed_count: int, is_last_page: bool) -> tuple[int, bool, bool]:
    """No avanza una página incompleta: permite reanudarla sin perder elementos."""
    page_complete = processed_count >= fetched_count
    return (page if page_complete else page - 1, page_complete and is_last_page, page_complete)


def checkpoint_dataset_name(source_dataset: str | None) -> str:
    """Normaliza el dataset V2 al identificador usado por la deduplicación local."""
    return {
        "curated_seed": "local_curated",
        "usda_foundation": "foundation",
        "usda_sr_legacy": "sr_legacy",
        "usda_fndds": "fndds",
        "usda_branded": "branded",
        "open_food_facts": "openfoodfacts",
    }.get(source_dataset or "", source_dataset or "local_curated")


def supabase_sync_existing_keys(
    supabase_url: str,
    service_role_key: str,
    checkpoint_db: LocalCheckpointDB,
    page_size: int = 1000,
) -> int:
    """Precarga claves existentes de public.foods para evitar reimportar o duplicar registros."""
    offset = 0
    total = 0
    headers = {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
        "Accept": "application/json",
    }
    # El esquema V2 ya no expone los campos legacy barcode/dataset/completeness_score.
    cols = "id,canonical_key,fdc_id,category,name_es,preparation_state,brand_name,is_branded,source_dataset,calories,protein,carbohydrates,fat"
    while True:
        endpoint = f"{supabase_url.rstrip('/')}/rest/v1/foods?select={cols}&order=id.asc&limit={page_size}&offset={offset}"
        req = urllib.request.Request(endpoint, headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=30) as resp:
            batch = json.loads(resp.read().decode("utf-8"))
        if not batch:
            break
        for r in batch:
            row = {
                "id": r["id"],
                "canonical_key": r.get("canonical_key"),
                "fdc_id": r.get("fdc_id"),
                "barcode": None,
                "category": r.get("category") or "comidas_preparadas",
                "name_es": r.get("name_es") or "",
                "preparation_state": r.get("preparation_state") or "unknown",
                "brand_name": r.get("brand_name"),
                "is_branded": bool(r.get("is_branded")),
                "dataset": checkpoint_dataset_name(r.get("source_dataset")),
                "completeness_score": 80,
                "calories": r.get("calories"),
                "protein": r.get("protein"),
                "carbohydrates": r.get("carbohydrates"),
                "fat": r.get("fat"),
            }
            checkpoint_db.check_and_register(row)
            total += 1
        if len(batch) < page_size:
            break
        offset += page_size
    checkpoint_db.conn.commit()
    return total


def catalog_v2_payload(row: dict[str, Any]) -> dict[str, Any]:
    """Convierte el formato interno legacy al contrato de import_upsert_foods V2."""
    payload = dict(row)
    dataset = str(payload.get("source_dataset") or payload.get("dataset") or "nutremio_local")
    dataset = {
        "foundation": "usda_foundation",
        "sr_legacy": "usda_sr_legacy",
        "fndds": "usda_fndds",
        "openfoodfacts": "open_food_facts",
        "branded": "usda_branded",
        "local_curated": "curated_seed",
    }.get(dataset, dataset)
    translation_status = str(payload.get("translation_status") or "verified")
    review_status = str(payload.get("review_status") or (
        "pending_review" if translation_status in ("untranslated", "needs_review") else "approved"
    ))
    if review_status not in ("approved", "pending_review"):
        review_status = "pending_review"

    payload["source_dataset"] = dataset
    payload["review_status"] = review_status
    requested_verification = payload.get("verification_level")
    # Solo el catálogo local revisado y versionado puede entrar como curado.
    if dataset == "curated_seed":
        verification_level = "curated"
    elif requested_verification in ("auto_rules", "unverified"):
        verification_level = str(requested_verification)
    else:
        verification_level = "auto_rules" if review_status == "approved" else "unverified"
    payload["verification_level"] = verification_level
    payload["translation_method"] = payload.get("translation_method") or (
        "manual" if dataset == "curated_seed"
        else "source_es" if translation_status == "verified" and payload.get("original_language") == "es"
        else "glossary_v1" if translation_status in ("translated", "verified")
        else "needs_review"
    )
    if payload.get("translation_confidence") is None:
        if translation_status == "verified":
            payload["translation_confidence"] = 1.0
        elif translation_status == "translated":
            payload["translation_confidence"] = 0.85
    payload["unknown_terms"] = payload.get("unknown_terms") or []
    payload["synonyms"] = payload.get("synonyms") or []
    payload["regional_names"] = payload.get("regional_names") or []
    micronutrients = dict(payload.get("micronutrients") or {})
    # El esquema V2 almacena colesterol y sal dentro de micronutrients.
    if payload.get("cholesterol") is not None:
        micronutrients.setdefault("cholesterol", payload["cholesterol"])
    if payload.get("salt") is not None:
        micronutrients.setdefault("salt", payload["salt"])
    payload["micronutrients"] = micronutrients
    payload["portions"] = payload.get("portions") or []
    payload["source_description"] = payload.get("source_description") or payload.get("original_name") or payload.get("name_es")
    payload.pop("dataset", None)
    # Estos campos pertenecen al antiguo esquema de calidad y no forman parte del contrato V2.
    for legacy in ("barcode", "completeness_score", "completeness_level", "quality_score",
                   "quality_flags", "translation_status", "search_text", "external_refs",
                   "cholesterol", "salt"):
        payload.pop(legacy, None)
    return payload


def supabase_upsert_foods(
    supabase_url: str,
    service_role_key: str,
    rows: list[dict[str, Any]],
    max_retries: int = 4,
) -> None:
    """Inserta por el RPC V2; nunca hace upsert directo sobre public.foods."""
    if not rows:
        return
    endpoint = f"{supabase_url.rstrip('/')}/rest/v1/rpc/import_upsert_foods"
    headers = {
        "apikey": service_role_key,
        "Authorization": f"Bearer {service_role_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    normalized = [catalog_v2_payload(row) for row in rows]
    # El RPC limita cada llamada a 500 filas.
    for offset in range(0, len(normalized), 500):
        chunk = normalized[offset:offset + 500]
        payload = json.dumps({"p_rows": chunk}, ensure_ascii=False).encode("utf-8")
        for attempt in range(max_retries + 1):
            req = urllib.request.Request(endpoint, data=payload, headers=headers, method="POST")
            try:
                with urllib.request.urlopen(req, timeout=60) as resp:
                    body = resp.read().decode("utf-8", errors="replace")
                    result = json.loads(body) if body else {}
                errors = result.get("errors", []) if isinstance(result, dict) else []
                if errors:
                    preview = "; ".join(
                        f"{e.get('source_id', '?')}: {e.get('error', 'error')}" for e in errors[:5]
                    )
                    raise RuntimeError(
                        f"import_upsert_foods rechazó {len(errors)} fila(s): {preview}"
                    )
                break
            except urllib.error.HTTPError as err:
                if err.code in (429, 500, 502, 503, 504) and attempt < max_retries:
                    time.sleep(min(2 ** attempt, 20))
                    continue
                detail = err.read().decode("utf-8", errors="replace")
                raise RuntimeError(f"Supabase RPC import_upsert_foods HTTP {err.code}: {detail}") from err
            except urllib.error.URLError as err:
                if attempt < max_retries:
                    time.sleep(min(2 ** attempt, 20))
                    continue
                raise RuntimeError(f"Supabase network error: {err}") from err
