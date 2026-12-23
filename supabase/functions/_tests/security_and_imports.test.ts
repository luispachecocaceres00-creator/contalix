import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from '../_shared/auth.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

test('timingSafeEqual: iguales, distintos, longitudes distintas y vacíos', () => {
  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'abcd'), false);
  assert.equal(timingSafeEqual('', 'x'), false);
  assert.equal(timingSafeEqual('ñandú', 'ñandú'), true);
});

for (const fn of ['importar-usda', 'importar-openfoodfacts']) {
  test(`${fn}: secreto con comparación en tiempo constante y errores genéricos`, () => {
    const src = read(`${fn}/index.ts`);
    assert.ok(src.includes('timingSafeEqual('), 'debe usar timingSafeEqual');
    assert.ok(!/x-import-secret'\)\s*!==/.test(src), 'no debe comparar el secreto con !==');
    assert.ok(!/error: error instanceof Error \? error\.message/.test(src), 'no debe devolver error.message');
  });
}

// Detecta imports relativos rotos (p. ej. './_shared/' dentro de una carpeta de función).
function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith('.ts') ? [p] : [];
  });
}
test('todos los imports relativos de funciones y _shared resuelven a un archivo existente', () => {
  const broken: string[] = [];
  for (const f of tsFiles(root)) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
      if (!existsSync(resolve(dirname(f), m[1]))) broken.push(`${f.replace(root, '')} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('ninguna función Edge devuelve err.message al cliente', () => {
  for (const fn of ['buscar-alimentos', 'detalle-alimento', 'importar-usda', 'importar-openfoodfacts']) {
    const src = read(`${fn}/index.ts`);
    assert.ok(!/error:\s*(?:\n\s*)?(?:error|err) instanceof Error\s*\n?\s*\?\s*(?:error|err)\.message/.test(src), `${fn} expone el mensaje interno`);
  }
});
