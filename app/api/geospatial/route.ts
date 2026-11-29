import { NextRequest, NextResponse } from 'next/server';
import { parseOverpassToEnvironment, type OverpassResponse } from '@/lib/geospatial/osmParser';

const NOMINATIM_ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const USER_AGENT = 'SirenZeroDisasterPreparedness/1.0 (https://sirenzero.app)';

interface NominatimHit {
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

/**
 * GET /api/geospatial?q=<place name>
 * Searches real-world places via OpenStreetMap Nominatim.
 */
export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  if (query.length < 2 || query.length > 120) {
    return NextResponse.json(
      { error: 'Please enter a location name between 2 and 120 characters.' },
      { status: 400 }
    );
  }

  try {
    const url = new URL(NOMINATIM_ENDPOINT);
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '5');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return NextResponse.json(
        { error: `Location lookup failed (${res.status}). Try again or pick a preset neighbourhood.` },
        { status: 502 }
      );
    }

    const hits = (await res.json()) as NominatimHit[];
    const results = hits.map((h) => {
      const addr = h.address ?? {};
      const shortName =
        addr.neighbourhood ||
        addr.suburb ||
        addr.town ||
        addr.city ||
        h.display_name.split(',')[0].trim();
      const region = [addr.city || addr.town, addr.state].filter(Boolean).join(', ');
      return {
        id: `osm-${h.place_id}`,
        name: shortName,
        region: region || h.display_name.split(',').slice(1, 3).join(',').trim(),
        country: addr.country || 'Malaysia',
        displayName: h.display_name,
        lat: Number(h.lat),
        lon: Number(h.lon),
      };
    });

    return NextResponse.json({ results });
  } catch (err) {
    const message = err instanceof Error && err.name === 'AbortError'
      ? 'Location search timed out. Please try again.'
      : 'Unable to reach OpenStreetMap geocoding service.';
    return NextResponse.json({ error: message }, { status: 504 });
  }
}

/**
 * POST /api/geospatial
 * Fetches real-world buildings, roads, waterways, and relief centres from Overpass API
 * for a validated (lat, lon) bounding radius and converts them into a 3D GeoEnvironment.
 */
export async function POST(req: NextRequest) {
  let body: {
    lat?: number;
    lon?: number;
    name?: string;
    region?: string;
    country?: string;
    radiusMeters?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) {
    return NextResponse.json({ error: 'Valid latitude and longitude coordinates are required.' }, { status: 400 });
  }

  const radiusMeters = Math.max(180, Math.min(350, Number(body.radiusMeters) || 260));
  const name = String(body.name || 'Selected Neighbourhood').slice(0, 80);
  const region = String(body.region || '').slice(0, 80);
  const country = String(body.country || '').slice(0, 60);

  const overpassQuery = `
[out:json][timeout:14];
(
  way["building"](around:${radiusMeters},${lat},${lon});
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)$"](around:${radiusMeters + 60},${lat},${lon});
  way["waterway"~"^(river|canal|stream|drain)$"](around:${radiusMeters + 90},${lat},${lon});
  way["natural"="water"](around:${radiusMeters + 90},${lat},${lon});
  node["amenity"~"^(school|community_centre|shelter|townhall|place_of_worship)$"](around:${radiusMeters + 80},${lat},${lon});
);
out body geom;
`;

  let lastError = 'Overpass geospatial service did not respond.';
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': USER_AGENT,
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        lastError = `OpenStreetMap Overpass returned HTTP ${res.status}.`;
        continue;
      }

      const raw = (await res.json()) as OverpassResponse;
      if (!raw || !Array.isArray(raw.elements)) {
        lastError = 'OpenStreetMap returned an empty geospatial dataset.';
        continue;
      }

      const env = parseOverpassToEnvironment(raw, {
        id: `live-${lat.toFixed(4)}-${lon.toFixed(4)}`,
        name,
        region,
        country,
        center: { lat, lon },
        radiusMeters,
      });

      if (env.buildings.length < 3 && env.roads.length < 2) {
        return NextResponse.json(
          {
            error:
              'Very little OpenStreetMap building or road data exists at this exact pin. Try a nearby town centre or residential neighbourhood.',
          },
          { status: 422 }
        );
      }

      return NextResponse.json({ environment: env });
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'OpenStreetMap reconstruction timed out. Please try again.'
          : 'Network error while fetching OpenStreetMap surroundings.';
    }
  }

  return NextResponse.json({ error: lastError }, { status: 502 });
}
