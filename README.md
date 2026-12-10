# Nutremio (Contalix)

Repositorio unificado de Nutremio con aplicación móvil principal en **Flutter (Android)**, backend compartido en **Supabase** y cliente web complementario en **React + Vite + TypeScript**.

## Estructura del proyecto

- `lib/`, `test/`, `pubspec.yaml`, `analysis_options.yaml`, `codemagic.yaml`: Aplicación móvil principal en Flutter (Android) y pipeline de compilación Codemagic.
- `web/`: Cliente web complementario en React, Vite, TypeScript y Tailwind CSS.
- `data/legumes_catalog.json`: Fuente canónica compartida del catálogo nutricional local.
- `supabase/`: Esquemas SQL, migraciones, semilla (`seed_legumes.sql`) y Edge Functions compartidas por ambas aplicaciones.
- `package.json`: Puente mínimo en la raíz para delegar los comandos web (`dev`, `build`, `lint`, `preview`) hacia `web/`.

## Ejecución del cliente web (`web/`)

```bash
cd web
npm install
npm run dev
```

O desde la raíz mediante el puente:

```bash
npm run dev
```

## Compilación Android (Flutter / Codemagic)

La aplicación Android sigue compilándose desde la raíz mediante `pubspec.yaml`, `lib/` y el workflow `android-apk-prueba` definido en `codemagic.yaml`.
