// Cliente de USDA FDC con control de límites, reintentos y errores tipados.
// `fetchFn` se inyecta para poder probarlo sin red.

export class RateLimitError extends Error {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number, msg = 'Límite de la API de USDA alcanzado') {
    super(msg); this.name = 'RateLimitError'; this.retryAfterSeconds = retryAfterSeconds;
  }
}
export class UsdaApiError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.name = 'UsdaApiError'; this.status = status; }
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface UsdaClientOptions {
  apiKey: string;
  fetchFn?: FetchFn;
  baseUrl?: string;
  maxRetries?: number;
  timeoutMs?: number;
  /** Si `x-ratelimit-remaining` baja de este valor, se detiene antes de recibir 429. */
  minRemaining?: number;
  sleep?: (ms: number) => Promise<void>;
}

export class UsdaClient {
  private o: Required<Omit<UsdaClientOptions, 'fetchFn' | 'sleep'>> & { fetchFn: FetchFn; sleep: (ms: number) => Promise<void> };
  remaining: number | null = null;
  requests = 0;

  constructor(opts: UsdaClientOptions) {
    this.o = {
      apiKey: opts.apiKey,
      baseUrl: opts.baseUrl ?? 'https://api.nal.usda.gov/fdc/v1',
      maxRetries: opts.maxRetries ?? 3,
      timeoutMs: opts.timeoutMs ?? 20000,
      minRemaining: opts.minRemaining ?? 20,
      fetchFn: opts.fetchFn ?? ((u, i) => fetch(u, i)),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    };
  }

  private async request(path: string, init: RequestInit = {}, query: Record<string, string> = {}): Promise<any> {
    if (this.remaining !== null && this.remaining < this.o.minRemaining) {
      throw new RateLimitError(3600, `Quedan ${this.remaining} solicitudes en la ventana; se detiene por seguridad.`);
    }
    const url = new URL(this.o.baseUrl + path);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    url.searchParams.set('api_key', this.o.apiKey);

    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.o.maxRetries; attempt++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), this.o.timeoutMs);
      try {
        this.requests++;
        const res = await this.o.fetchFn(url.toString(), { ...init, signal: ctrl.signal });
        clearTimeout(t);
        const rem = res.headers.get('x-ratelimit-remaining');
        if (rem !== null && !Number.isNaN(Number(rem))) this.remaining = Number(rem);

        if (res.status === 429) {
          const ra = Number(res.headers.get('retry-after'));
          throw new RateLimitError(Number.isFinite(ra) && ra > 0 ? ra : 3600);
        }
        if (res.status >= 500) throw new UsdaApiError(res.status, `USDA respondió ${res.status}`);
        if (!res.ok) {
          // 4xx no reintentables (clave inválida, parámetros erróneos).
          const body = (await res.text()).slice(0, 300);
          throw new NonRetryable(new UsdaApiError(res.status, `USDA respondió ${res.status}: ${body}`));
        }
        return await res.json();
      } catch (e) {
        clearTimeout(t);
        if (e instanceof RateLimitError) throw e;
        if (e instanceof NonRetryable) throw e.inner;
        lastErr = e;
        if (attempt < this.o.maxRetries) await this.o.sleep(500 * 2 ** attempt);
      }
    }
    if (lastErr instanceof UsdaApiError) throw lastErr;
    throw new UsdaApiError(0, `No se pudo conectar con USDA: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
  }

  /** Página de alimentos de un dataset, orden estable por fdcId. */
  async listFoods(dataType: string, pageNumber: number, pageSize: number): Promise<any[]> {
    const data = await this.request('/foods/list', {}, {
      dataType, pageNumber: String(pageNumber), pageSize: String(Math.min(pageSize, 200)),
      sortBy: 'fdcId', sortOrder: 'asc',
    });
    if (!Array.isArray(data)) throw new UsdaApiError(502, 'Respuesta inesperada de /foods/list');
    return data;
  }

  /** Detalle completo (todos los nutrientes y porciones) de hasta 20 alimentos. */
  async getFoods(fdcIds: number[]): Promise<any[]> {
    if (fdcIds.length === 0) return [];
    if (fdcIds.length > 20) throw new Error('USDA admite hasta 20 fdcIds por solicitud');
    const data = await this.request('/foods', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fdcIds, format: 'full' }),
    });
    if (!Array.isArray(data)) throw new UsdaApiError(502, 'Respuesta inesperada de /foods');
    return data;
  }
}

class NonRetryable {
  inner: Error;
  constructor(inner: Error) { this.inner = inner; }
}
