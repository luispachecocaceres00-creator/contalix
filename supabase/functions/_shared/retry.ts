// Clasificación de errores por registro: transitorio (se reintenta hasta el
// límite) o permanente (determinista: reintentar no sirve → cuarentena).

export type ErrorKind = 'transient' | 'permanent';

export const DEFAULT_MAX_RECORD_ATTEMPTS = 3;

const PERMANENT_PATTERNS = [
  /violates check constraint/i, /violates not-null/i, /violates foreign key/i,
  /invalid input syntax/i, /out of range/i, /numeric field overflow/i,
  /value too long/i, /faltan campos obligatorios/i, /review_status de importación/i,
  /malformed/i, /invalid byte sequence/i,
];
const TRANSIENT_PATTERNS = [
  /deadlock/i, /timeout|timed out/i, /connection|conexi[oó]n/i, /could not serialize/i,
  /canceling statement/i, /too many/i, /temporar/i, /5\d\d\b/, /detalle_no_devuelto/i,
];

export function classifyRecordError(message: string): ErrorKind {
  const m = message ?? '';
  if (TRANSIENT_PATTERNS.some((re) => re.test(m))) return 'transient';
  if (PERMANENT_PATTERNS.some((re) => re.test(m))) return 'permanent';
  // Desconocido: se trata como transitorio, pero el límite de intentos lo aísla igualmente.
  return 'transient';
}

export function clampMaxAttempts(n: unknown): number {
  const v = Math.trunc(Number(n));
  if (!Number.isFinite(v) || v < 1) return DEFAULT_MAX_RECORD_ATTEMPTS;
  return Math.min(v, 10);
}
