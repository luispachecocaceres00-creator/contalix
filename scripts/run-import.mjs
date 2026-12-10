#!/usr/bin/env node
// Ejecuta una etapa de importación llamando a la Edge Function en bucle
// hasta completar, agotar el límite de USDA o fallar. Es reanudable: si se
// corta, vuelve a ejecutar el MISMO comando y continúa desde el cursor.
//
//   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_ANON_KEY=eyJ... \
//   USDA_IMPORT_SECRET=... node scripts/run-import.mjs foundation
//
// Etapas: foundation | sr_legacy | fndds | off:<pais> | reclassify:<dataset> | status
// Opciones: --dry-run (no escribe), --restart (vuelve al inicio)
const [, , stage, ...flags] = process.argv;
const { SUPABASE_URL, SUPABASE_ANON_KEY, USDA_IMPORT_SECRET } = process.env;
if (!stage || !SUPABASE_URL || !SUPABASE_ANON_KEY || !USDA_IMPORT_SECRET) {
  console.error('Uso: SUPABASE_URL=... SUPABASE_ANON_KEY=... USDA_IMPORT_SECRET=... node scripts/run-import.mjs <etapa> [--dry-run] [--restart]');
  process.exit(2);
}
const dryRun = flags.includes('--dry-run');
let restart = flags.includes('--restart');

async function call(fn, body) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}`, apikey: SUPABASE_ANON_KEY, 'x-import-secret': USDA_IMPORT_SECRET },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 300) }; }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${data.error ?? text.slice(0, 200)}`);
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loop() {
  if (stage === 'status') { console.log(JSON.stringify(await call('importar-usda', { action: 'status' }), null, 2)); return; }

  if (stage.startsWith('reclassify:')) {
    const dataset = stage.split(':')[1];
    let afterId = null, total = 0;
    for (;;) {
      const r = await call('importar-usda', { action: 'reclassify', dataset, limit: 200, afterId, dryRun });
      total += r.promoted; afterId = r.lastId;
      console.log(`examinados ${r.examined} · promovidos ${r.promoted} · siguen pendientes ${r.stillPending}`);
      if (r.done) break;
    }
    console.log(`Listo. Promovidos en total: ${total}${dryRun ? ' (simulación)' : ''}`);
    return;
  }

  const isOff = stage.startsWith('off:');
  const fn = isOff ? 'importar-openfoodfacts' : 'importar-usda';
  for (;;) {
    const body = isOff
      ? { country: stage.split(':')[1] || 'chile', pageSize: 50, maxPages: 2, maxItems: 2000, dryRun, restart }
      : { action: 'import', dataset: stage, pageSize: 50, maxPages: 2, dryRun, restart };
    restart = false;
    const r = await call(fn, body);
    console.log(`[${r.status}] página siguiente: ${r.nextPage ?? '-'} · ${JSON.stringify(r.stats)}`);
    if (r.status === 'completed') { console.log('Etapa completada.'); return; }
    if (r.status === 'rate_limited') { console.log(`Límite de la API. Reintenta en ~${Math.ceil((r.retryAfterSeconds ?? 3600) / 60)} min con el mismo comando.`); return; }
    if (r.status === 'busy') { console.log('Otra ejecución está en curso; espera 2-3 minutos.'); return; }
    if (r.status === 'failed') { console.error('Falló:', r.error, '\nPuedes reanudar con el mismo comando.'); process.exit(1); }
    if (dryRun) { console.log('Simulación: se detiene tras un lote.'); return; }
    await sleep(1500);
  }
}
loop().catch((e) => { console.error('Error:', e.message); process.exit(1); });
