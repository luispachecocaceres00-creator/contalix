import test from 'node:test';
import assert from 'node:assert/strict';
import { makeDb } from '../_shared/db_supabase.ts';

// Contrato TS↔SQL: nombres y parámetros de las RPC que usa el importador.
// Si cambian aquí, deben cambiar en las migraciones (y viceversa).
test('contrato RPC: updatePendingDiagnostics llama update_pending_food_diagnostics({p_rows})', async () => {
  const calls: Array<{ fn: string; args: any }> = [];
  const supabase = { rpc: async (fn: string, args: any) => { calls.push({ fn, args }); return { data: 1, error: null }; } };
  const rows = [{ id: 'usda-1', unknown_terms: ['x'], translation_method: 'glossary_v38', translation_confidence: 0.5 }];
  await makeDb(supabase).updatePendingDiagnostics(rows);
  assert.deepEqual(calls, [{ fn: 'update_pending_food_diagnostics', args: { p_rows: rows } }]);
});

test('contrato RPC: sin filas no llama a la base', async () => {
  const supabase = { rpc: async () => { throw new Error('no debía llamarse'); } };
  await makeDb(supabase).updatePendingDiagnostics([]);
});

test('contrato RPC: un error de la RPC se propaga (no se ignora)', async () => {
  const supabase = { rpc: async () => ({ data: null, error: { message: 'function does not exist' } }) };
  await assert.rejects(() => makeDb(supabase).updatePendingDiagnostics([{ id: 'a', unknown_terms: [], translation_method: 'm', translation_confidence: 1 }]), /updatePendingDiagnostics/);
});

test('contrato RPC: upsertFoods e import_acquire_lease usan los nombres de parámetros de la migración', async () => {
  const calls: Array<{ fn: string; args: any }> = [];
  const supabase = { rpc: async (fn: string, args: any) => { calls.push({ fn, args }); return { data: fn === 'import_acquire_lease' ? true : { promoted: 0 }, error: null }; } };
  const db = makeDb(supabase);
  await db.acquireLease('usda:sr_legacy', 'usda_sr_legacy', 150);
  await db.upsertFoods([{ id: 'usda-1', canonical_key: 'k', name_es: 'n', source_id: '1', source_dataset: 'usda_sr_legacy', review_status: 'approved' }]);
  assert.deepEqual(Object.keys(calls[0].args).sort(), ['p_job_key', 'p_seconds', 'p_source_dataset']);
  assert.equal(calls[1].fn, 'import_upsert_foods');
  assert.deepEqual(Object.keys(calls[1].args), ['p_rows']);
});

test('contrato RPC: reevaluación y fallos por registro usan las RPC de la migración 202612170003', async () => {
  const calls: Array<{ fn: string; args: any }> = [];
  const supabase = { rpc: async (fn: string, args: any) => { calls.push({ fn, args }); return { data: [], error: null }; } };
  const db = makeDb(supabase);
  await db.markReevaluated([{ source_dataset: 'usda_sr_legacy', source_id: '1', classifier_version: 'glossary_v39', result: 'eligible' }]);
  await db.recordFailures([{ source_dataset: 'usda_sr_legacy', source_id: '1', original_name: null, reason: 'x', error_kind: 'transient', job_key: 'j', classifier_version: 'glossary_v39' }], 3);
  assert.deepEqual(calls.map((c) => c.fn), ['import_log_mark_reevaluated', 'import_log_record_failures']);
  assert.deepEqual(Object.keys(calls[0].args), ['p_rows']);
  assert.deepEqual(Object.keys(calls[1].args).sort(), ['p_max_attempts', 'p_rows']);
});
