// Implementación de ImportDb sobre Supabase (service_role). Solo la usan las
// Edge Functions de importación; nunca se expone al cliente.
import type { ImportDb } from './importer.ts';

// deno-lint-ignore no-explicit-any
export function makeDb(supabase: any): ImportDb {
  const must = (error: { message: string } | null, ctx: string) => {
    if (error) throw new Error(`${ctx}: ${error.message}`);
  };
  return {
    async acquireLease(jobKey, dataset, seconds) {
      const { data, error } = await supabase.rpc('import_acquire_lease', {
        p_job_key: jobKey, p_source_dataset: dataset, p_seconds: seconds,
      });
      must(error, 'lease');
      return data === true;
    },
    async getJob(jobKey) {
      const { data, error } = await supabase.from('import_jobs').select('status,cursor,stats').eq('job_key', jobKey).maybeSingle();
      must(error, 'getJob');
      return data ?? null;
    },
    async saveJob(jobKey, patch) {
      const { error } = await supabase.from('import_jobs').update({ ...patch, updated_at: new Date().toISOString() }).eq('job_key', jobKey);
      must(error, 'saveJob');
    },
    async existingStatuses(dataset, sourceIds) {
      const out: Record<string, string> = {};
      if (sourceIds.length === 0) return out;
      const { data, error } = await supabase.from('foods').select('source_id,review_status')
        .eq('source_dataset', dataset).in('source_id', sourceIds);
      must(error, 'existingStatuses');
      for (const r of data ?? []) out[r.source_id] = r.review_status;
      // Los ya rechazados (platos, datos imposibles) tampoco se vuelven a descargar.
      const { data: rej, error: e2 } = await supabase.from('food_import_log').select('source_id')
        .eq('source_dataset', dataset).eq('outcome', 'rejected').in('source_id', sourceIds);
      must(e2, 'existingStatuses(log)');
      for (const r of rej ?? []) if (!(r.source_id in out)) out[r.source_id] = 'rejected';
      return out;
    },
    async upsertFoods(rows) {
      const { data, error } = await supabase.rpc('import_upsert_foods', { p_rows: rows });
      must(error, 'import_upsert_foods');
      return data;
    },
    async logEntries(entries) {
      if (entries.length === 0) return;
      const { error } = await supabase.from('food_import_log')
        .upsert(entries.map((e) => ({ ...e, updated_at: new Date().toISOString() })), { onConflict: 'source_dataset,source_id' });
      must(error, 'logEntries');
    },
    async clearLog(dataset, sourceIds) {
      if (sourceIds.length === 0) return;
      const { error } = await supabase.from('food_import_log').delete().eq('source_dataset', dataset).in('source_id', sourceIds);
      must(error, 'clearLog');
    },
    async listPending(dataset, afterId, limit) {
      let q = supabase.from('foods').select('*').eq('source_dataset', dataset).eq('review_status', 'pending_review')
        .eq('locked', false).order('id', { ascending: true }).limit(limit);
      if (afterId) q = q.gt('id', afterId);
      const { data, error } = await q;
      must(error, 'listPending');
      return data ?? [];
    },
  };
}
