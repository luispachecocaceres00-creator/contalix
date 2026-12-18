// Implementación de ImportDb sobre Supabase (service_role). Solo la usan las
// Edge Functions de importación; nunca se expone al cliente.
import type { ImportDb } from './importer.ts';

const SOURCE_DATASET_MAP: Record<string, string> = {
  foundation: 'usda_foundation',
  sr_legacy: 'usda_sr_legacy',
  fndds: 'usda_fndds',
  branded: 'usda_branded',
  openfoodfacts: 'open_food_facts',
  local_curated: 'curated_seed',
};

export function toCatalogV2Payload(row: Record<string, unknown>): Record<string, unknown> {
  const dataset = String(row.source_dataset ?? row.dataset ?? 'nutremio_local');
  const source_dataset = SOURCE_DATASET_MAP[dataset] ?? dataset;
  const translationStatus = String(row.translation_status ?? 'verified');
  const requestedReview = String(row.review_status ?? (
    ['untranslated', 'needs_review'].includes(translationStatus) ? 'pending_review' : 'approved'
  ));
  const review_status = ['approved', 'pending_review'].includes(requestedReview)
    ? requestedReview
    : 'pending_review';
  const requestedVerification = String(row.verification_level ?? '');
  const verification_level = source_dataset === 'curated_seed'
    ? 'curated'
    : ['auto_rules', 'unverified'].includes(requestedVerification)
      ? requestedVerification
      : review_status === 'approved' ? 'auto_rules' : 'unverified';
  const requestedMethod = typeof row.translation_method === 'string' ? row.translation_method : '';
  const translation_method = requestedMethod || (
    source_dataset === 'curated_seed'
      ? 'manual'
      : translationStatus === 'verified' && row.original_language === 'es'
        ? 'source_es'
        : ['translated', 'verified'].includes(translationStatus)
          ? 'glossary_v1'
          : 'needs_review'
  );
  const translation_confidence = typeof row.translation_confidence === 'number'
    ? row.translation_confidence
    : translationStatus === 'verified' ? 1.0
      : translationStatus === 'translated' ? 0.85 : null;

  const payload: Record<string, unknown> = { ...row };
  for (const key of [
    'dataset', 'barcode', 'completeness_score', 'completeness_level', 'quality_score',
    'quality_flags', 'translation_status', 'search_text', 'external_refs', 'cholesterol', 'salt',
  ]) delete payload[key];

  const micronutrients = row.micronutrients && typeof row.micronutrients === 'object'
    ? { ...(row.micronutrients as Record<string, unknown>) }
    : {};
  if (row.cholesterol !== null && row.cholesterol !== undefined) micronutrients.cholesterol = row.cholesterol;
  if (row.salt !== null && row.salt !== undefined) micronutrients.salt = row.salt;

  return {
    ...payload,
    source_dataset,
    review_status,
    verification_level,
    translation_method,
    translation_confidence,
    unknown_terms: Array.isArray(row.unknown_terms) ? row.unknown_terms : [],
    micronutrients,
  };
}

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
      // Rechazados y en cuarentena tampoco se vuelven a procesar (los de cuarentena
      // se reencolan explícitamente con import_log_requeue).
      const { data: rej, error: e2 } = await supabase.from('food_import_log').select('source_id,outcome')
        .eq('source_dataset', dataset).in('outcome', ['rejected', 'quarantined']).in('source_id', sourceIds);
      must(e2, 'existingStatuses(log)');
      for (const r of rej ?? []) if (!(r.source_id in out)) out[r.source_id] = r.outcome;
      return out;
    },
    async upsertFoods(rows) {
      const payloads = rows.map(toCatalogV2Payload);
      const { data, error } = await supabase.rpc('import_upsert_foods', { p_rows: payloads });
      must(error, 'import_upsert_foods');
      return data;
    },
    async logEntries(entries) {
      if (entries.length === 0) return;
      const { error } = await supabase.from('food_import_log')
        .upsert(entries.map((e) => ({ ...e, updated_at: new Date().toISOString() })), { onConflict: 'source_dataset,source_id' });
      must(error, 'logEntries');
    },
    async recordFailures(failures, maxAttempts) {
      if (failures.length === 0) return [];
      const { data, error } = await supabase.rpc('import_log_record_failures', {
        p_rows: failures, p_max_attempts: maxAttempts,
      });
      must(error, 'import_log_record_failures');
      return Array.isArray(data) ? data : [];
    },
    async clearLog(dataset, sourceIds) {
      if (sourceIds.length === 0) return;
      const { error } = await supabase.from('food_import_log').delete().eq('source_dataset', dataset).in('source_id', sourceIds);
      must(error, 'clearLog');
    },
    async updatePendingDiagnostics(rows) {
      if (rows.length === 0) return;
      const { error } = await supabase.rpc('update_pending_food_diagnostics', {
        p_rows: rows,
      });
      must(error, 'updatePendingDiagnostics');
    },
    async listRejected(dataset, filter, afterId, limit) {
      let q = supabase.from('food_import_log')
        .select('source_id,original_name,reason,source_category,classifier_version')
        .eq('source_dataset', dataset).eq('outcome', 'rejected')
        .lt('reevaluation_attempts', filter.maxAttempts);
      // Fase B: elegibles, intentos interrumpidos y errores transitorios (los permanentes no se reintentan).
      if (filter.onlyEligible) q = q.in('reevaluation_result', ['eligible', 'promotion_attempt', 'error_transient']);
      else q = q.or(`reevaluation_version.is.null,reevaluation_version.neq.${filter.notReevaluatedWith}`);
      if (filter.reasonPrefix) {
        const escaped = filter.reasonPrefix.replace(/([\\%_])/g, '\\$1');
        q = q.like('reason', `${escaped}%`);
      }
      q = q.order('source_id', { ascending: true }).limit(limit);
      if (afterId) q = q.gt('source_id', afterId);
      const { data, error } = await q;
      must(error, 'listRejected');
      return data ?? [];
    },
    async markReevaluated(rows) {
      if (rows.length === 0) return;
      const { error } = await supabase.rpc('import_log_mark_reevaluated', { p_rows: rows });
      must(error, 'import_log_mark_reevaluated');
    },
    async listPending(dataset, afterId, limit) {
      let q = supabase.from('foods')
        .select('id,canonical_key,original_name,category,source_category,calories,protein,carbohydrates,fat,saturated_fat,monounsaturated_fat,polyunsaturated_fat,fiber,sugars,micronutrients,source,source_id,source_dataset,fdc_id,unknown_terms,translation_method,translation_confidence')
        .eq('source_dataset', dataset).eq('review_status', 'pending_review')
        .eq('locked', false).order('id', { ascending: true }).limit(limit);
      if (afterId) q = q.gt('id', afterId);
      const { data, error } = await q;
      must(error, 'listPending');
      return data ?? [];
    },
  };
}
