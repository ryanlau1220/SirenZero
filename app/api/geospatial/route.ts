import { NextRequest, NextResponse } from 'next/server';
import { parseOverpassToEnvironment } from '@/lib/geospatial/osmParser';
import { overpass } from '@/lib/geospatial/overpass';

import { nominatim, NominatimError } from '@/lib/geospatial/nominatim';
import { clientKey, createRateLimiter, readJsonBody, tooManyRequests } from '@/lib/server/rateLimit';

const MAX_BODY_BYTES = 4 * 1024;
// Searches are cached and throttled further before reaching Nominatim.
const searchLimiter = createRateLimiter({ limit: 15, windowMs: 60 * 1000 });
// Each reconstruction is a heavy Overpass query on a shared public server.
const reconstructLimiter = createRateLimiter({ limit: 6, windowMs: 60 * 1000 });

/**
 * GET /api/geospatial?q=<place name>
 * Searches real-world places via OpenStreetMap Nominatim.
 */
export async function GET(req: NextRequest) {
  const limit = searchLimiter.check(clientKey(req.headers));
  if (!limit.allowed) return tooManyRequests(limit.retryAfterSeconds);
  const query = req.nextUrl.searchParams.get('q')?.trim() ?? '';
  if (query.length < 2 || query.length > 120) {
    return NextResponse.json(
      { error: 'Please enter a location name between 2 and 120 characters.' },
      { status: 400 }
    );
  }

  try {
    const hits = await nominatim.search(query);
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
    if (err instanceof NominatimError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const message = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')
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
  const limit = reconstructLimiter.check(clientKey(req.headers));
  if (!limit.allowed) return tooManyRequests(limit.retryAfterSeconds);
  try {
    const raw = await readJsonBody(req, MAX_BODY_BYTES);
    if (raw === undefined) {
      return NextResponse.json({ error: 'Request body is too large.' }, { status: 413 });
    }
    if (typeof raw !== 'object' || raw === null) throw new SyntaxError('Not an object');
    body = raw as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const lat = typeof body.lat === 'number' ? body.lat : NaN;
  const lon = typeof body.lon === 'number' ? body.lon : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -85 || lat > 85 || lon < -180 || lon > 180) {
    return NextResponse.json({ error: 'Valid latitude and longitude coordinates are required.' }, { status: 400 });
  }

  const radiusMeters = Math.max(180, Math.min(350, Number(body.radiusMeters) || 260));
  const name = String(body.name || 'Selected Neighbourhood').slice(0, 80);
  const region = String(body.region || '').slice(0, 80);
  const country = String(body.country || '').slice(0, 60);

  try {
    const raw = await overpass.get(lat, lon, radiusMeters);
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
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'OpenStreetMap services are unavailable. Try again or choose an instant case study below.' },
      { status: 503 }
    );
  }
}
