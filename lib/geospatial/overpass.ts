import type { OverpassResponse } from './osmParser';

const ENDPOINTS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];
const ASIA_ENDPOINT = 'https://ovp.dresel.systems/api-as/interpreter';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_LIMIT = 20;

/** A bounding box avoids the more expensive radial search on public Overpass servers. */
export function buildOverpassQuery(lat: number, lon: number, radius: number): string {
  const bbox = (meters: number) => {
    const latDelta = meters / 111320;
    const lonDelta = meters / (111320 * Math.cos(lat * Math.PI / 180));
    return [Math.max(-90, lat - latDelta), Math.max(-180, lon - lonDelta), Math.min(90, lat + latDelta), Math.min(180, lon + lonDelta)].map((n) => n.toFixed(6)).join(',');
  };
  return `[out:json][timeout:10];
(
  way["building"](${bbox(radius)});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)$"](${bbox(radius + 60)});
  way["waterway"~"^(river|canal|stream|drain)$"](${bbox(radius + 90)});
  way["natural"="water"](${bbox(radius + 90)});
  node["amenity"~"^(school|community_centre|shelter|townhall|place_of_worship)$"](${bbox(radius + 80)});
);
out body geom;`;
}

export function createOverpassClient(options: { fetcher?: typeof fetch; timeoutMs?: number } = {}) {
  const fetcher = options.fetcher ?? fetch;
  const cache = new Map<string, { data: OverpassResponse; expires: number }>();
  const pending = new Map<string, Promise<OverpassResponse>>();

  async function fetchData(lat: number, lon: number, radius: number): Promise<OverpassResponse> {
    const query = buildOverpassQuery(lat, lon, radius);
    // The regional daily extract covers Malaysia and nearby locations, but is not global.
    const endpoints = lat >= 0.5 && lat <= 7.5 && lon >= 99 && lon <= 120
      ? [ASIA_ENDPOINT, ...ENDPOINTS]
      : ENDPOINTS;
    for (const endpoint of endpoints) {
      try {
        const response = await fetcher(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'SirenZeroDisasterPreparedness/1.0 (https://sirenzero.ai.studio)',
          },
          body: `data=${encodeURIComponent(query)}`,
          cache: 'no-store',
          signal: AbortSignal.timeout(options.timeoutMs ?? 12000),
        });
        if (!response.ok) continue;
        const raw = await response.json() as OverpassResponse & { remark?: string };
        if (!raw || !Array.isArray(raw.elements) || (raw.remark && /runtime error|timed out/i.test(raw.remark))) continue;
        return raw;
      } catch {
        // Try the next public instance. No location or query is logged.
      }
    }
    throw new Error('OpenStreetMap services are taking too long or unavailable. Try again, or choose an instant case study below.');
  }

  async function get(lat: number, lon: number, radius: number): Promise<OverpassResponse> {
    const key = `${lat},${lon},${radius}`;
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.data;
    if (cached) cache.delete(key);
    const existing = pending.get(key);
    if (existing) return existing;
    const request = fetchData(lat, lon, radius).then((data) => {
      // Empty responses are not cached, so a later attempt can recover.
      if (data.elements.length > 0) {
        if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        cache.set(key, { data, expires: Date.now() + CACHE_TTL_MS });
      }
      return data;
    }).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }

  return { get };
}

export const overpass = createOverpassClient();
