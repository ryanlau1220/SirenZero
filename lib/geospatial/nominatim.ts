const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const USER_AGENT = 'SirenZeroDisasterPreparedness/1.0 (https://sirenzero.ai.studio)';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_LIMIT = 200;

export interface NominatimHit {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    suburb?: string;
    neighbourhood?: string;
    city?: string;
    town?: string;
    state?: string;
    country?: string;
  };
}

export class NominatimError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = 'NominatimError';
  }
}

/**
 * Nominatim search with a per-instance throttle and a result cache. The public Nominatim usage
 * policy allows at most one request per second, so requests are spaced `minIntervalMs` apart and a
 * request that would wait longer than `maxWaitMs` is refused instead of queued.
 */
export function createNominatimClient(
  options: { fetcher?: typeof fetch; minIntervalMs?: number; maxWaitMs?: number; timeoutMs?: number } = {}
) {
  const fetcher = options.fetcher ?? fetch;
  const minIntervalMs = options.minIntervalMs ?? 1100;
  const maxWaitMs = options.maxWaitMs ?? 4000;
  const cache = new Map<string, { hits: NominatimHit[]; expires: number }>();
  let nextSlot = 0;

  async function search(query: string): Promise<NominatimHit[]> {
    const key = query.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.hits;
    if (cached) cache.delete(key);

    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    if (slot - now > maxWaitMs) {
      throw new NominatimError('Location search is busy. Please try again in a few seconds.', 503);
    }
    nextSlot = slot + minIntervalMs;
    if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));

    const url = new URL(NOMINATIM_ENDPOINT);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '5');
    const res = await fetcher(url.toString(), {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
    });
    if (!res.ok) {
      throw new NominatimError(`Location lookup failed (${res.status}). Try again or pick a preset neighbourhood.`, 502);
    }
    const hits = (await res.json()) as NominatimHit[];
    if (!Array.isArray(hits)) throw new NominatimError('Unexpected location lookup response.', 502);
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(key, { hits, expires: Date.now() + CACHE_TTL_MS });
    return hits;
  }

  return { search };
}

export const nominatim = createNominatimClient();
