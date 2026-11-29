import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRoad,
  estimateBuildingHeight,
  latLonToLocalXZ,
  localXZToLatLon,
  polygonArea,
} from './projection';
import { parseOverpassToEnvironment } from './osmParser';
import { CURATED_LOCATIONS } from './presets';
import { evaluateAllReliefRoutes, evaluateEvacuationRoute, MAX_ROAD_ACCESS_M } from './routing';
import { withJunctionKeys } from './junctions';
import type { GeoEnvironment, RoadFeature } from './types';
import { createInitialDisasterState } from '../rehearsal/engine';
import { buildOverpassQuery, createOverpassClient } from './overpass';

test('Overpass query uses bounded boxes and keeps required features', () => {
  const query = buildOverpassQuery(3.0325, 101.5344, 260);
  assert.ok(!query.includes('around:'));
  assert.match(query, /way\["building"\]\(3\./);
  assert.ok(query.includes('out body geom'));
  assert.ok(query.includes('waterway'));
});

test('Overpass client falls back, shares in-flight requests and caches successes', async () => {
  let calls = 0;
  const fetcher = (async () => {
    calls++;
    if (calls === 1) return new Response('busy', { status: 503 });
    return Response.json({ elements: [{ type: 'node', id: 1, lat: 3, lon: 101 }] });
  }) as typeof fetch;
  const client = createOverpassClient({ fetcher });
  const [first, second] = await Promise.all([client.get(3, 101, 260), client.get(3, 101, 260)]);
  assert.equal(calls, 2);
  assert.deepEqual(first, second);
  await client.get(3, 101, 260);
  assert.equal(calls, 2);
});

test('Overpass client does not cache failures or partial runtime errors', async () => {
  let calls = 0;
  const fetcher = (async () => {
    calls++;
    if (calls <= 2) return Response.json({ elements: [], remark: 'runtime error: query timed out' });
    return Response.json({ elements: [{ type: 'node', id: 1, lat: 3, lon: 101 }] });
  }) as typeof fetch;
  const client = createOverpassClient({ fetcher });
  await assert.rejects(client.get(40, -75, 260), /instant case study/);
  assert.equal((await client.get(40, -75, 260)).elements.length, 1);
  assert.equal(calls, 3);
});

test('regional Overpass endpoint is used only for covered locations', async () => {
  const hosts: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    hosts.push(new URL(String(input)).host);
    return Response.json({ elements: [{ type: 'node', id: 1, lat: 3, lon: 101 }] });
  }) as typeof fetch;
  const client = createOverpassClient({ fetcher });
  await client.get(3, 101, 260);
  await client.get(40, -75, 260);
  assert.equal(hosts[0], 'ovp.dresel.systems');
  assert.equal(hosts[1], 'overpass.private.coffee');
});

test('latLonToLocalXZ and localXZToLatLon round-trip accurately near Shah Alam', () => {
  const origin = { lat: 3.0257, lon: 101.5391 };
  const target = { lat: 3.0275, lon: 101.5411 };
  const projected = latLonToLocalXZ(target, origin);

  assert.ok(projected.x > 200 && projected.x < 240, `Expected easting ~222m, got ${projected.x}`);
  assert.ok(projected.z < -180 && projected.z > -220, `Expected northing -Z ~-200m, got ${projected.z}`);

  const recovered = localXZToLatLon(projected, origin);
  assert.ok(Math.abs(recovered.lat - target.lat) < 1e-6);
  assert.ok(Math.abs(recovered.lon - target.lon) < 1e-6);
});

test('OSM building height & road classification handle standard tags', () => {
  assert.equal(estimateBuildingHeight({ 'building:levels': '4' }, 100), 13.6);
  assert.equal(estimateBuildingHeight({ height: '18.5 m' }, 100), 18.5);
  assert.deepEqual(classifyRoad('primary'), { roadClass: 'primary', width: 11.5 });
  assert.equal(classifyRoad('unknown_track_type'), null);
});

test('polygonArea computes accurate square-meter footprint', () => {
  const square = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 20 },
    { x: 0, z: 20 },
  ];
  assert.equal(polygonArea(square), 200);
});

test('parseOverpassToEnvironment extracts buildings, roads, waterways, and relief centres', () => {
  const origin = { lat: 3.0257, lon: 101.5391 };
  const mockOverpass: import('./osmParser').OverpassResponse = {
    elements: [
      {
        type: 'way',
        id: 1001,
        tags: { waterway: 'river', name: 'Sungai Klang' },
        geometry: [
          { lat: 3.025, lon: 101.538 },
          { lat: 3.025, lon: 101.540 },
        ],
      },
      {
        type: 'way',
        id: 2001,
        tags: { highway: 'primary', name: 'Persiaran Budiman' },
        geometry: [
          { lat: 3.0255, lon: 101.5388 },
          { lat: 3.0265, lon: 101.5396 },
        ],
      },
      {
        type: 'way',
        id: 3001,
        tags: { building: 'school', amenity: 'school', name: 'SK Taman Sri Muda' },
        geometry: [
          { lat: 3.0264, lon: 101.5395 },
          { lat: 3.0264, lon: 101.5399 },
          { lat: 3.0267, lon: 101.5399 },
          { lat: 3.0267, lon: 101.5395 },
          { lat: 3.0264, lon: 101.5395 },
        ],
      },
      {
        type: 'way',
        id: 3002,
        tags: { building: 'house' },
        geometry: [
          { lat: 3.0256, lon: 101.5389 },
          { lat: 3.0256, lon: 101.5391 },
          { lat: 3.0258, lon: 101.5391 },
          { lat: 3.0258, lon: 101.5389 },
          { lat: 3.0256, lon: 101.5389 },
        ],
      },
    ],
  };

  const env = parseOverpassToEnvironment(mockOverpass, {
    id: 'test-area',
    name: 'Test Area',
    region: 'Selangor',
    country: 'Malaysia',
    center: origin,
    radiusMeters: 250,
  });

  assert.equal(env.waterways.length, 1);
  assert.equal(env.roads.length, 1);
  assert.equal(env.buildings.length, 2);
  assert.equal(env.reliefCentres.length, 1);
  assert.equal(env.reliefCentres[0].name, 'SK Taman Sri Muda');
});

test('evacuation routing detects road flooding and reroutes safely in Taman Sri Muda', () => {
  const sriMuda = CURATED_LOCATIONS[0];
  assert.ok(sriMuda.buildings.length > 50, 'Preset should have rich building density');
  assert.ok(sriMuda.reliefCentres.length >= 3, 'Preset should include multiple simulated shelters');

  const calm = createInitialDisasterState(sriMuda, 'calm');
  const calmRoutes = evaluateAllReliefRoutes(sriMuda, calm);
  assert.equal(calmRoutes[0].compromised, false);
  assert.ok(calmRoutes[0].path.length >= 2);

  const extremeFlood = {
    ...createInitialDisasterState(sriMuda, 'monsoon_surge'),
    floodDepth: 2.35,
  };
  const floodedRoute = evaluateEvacuationRoute(sriMuda, sriMuda.reliefCentres[0], extremeFlood);
  assert.equal(floodedRoute.compromised, true);
  assert.ok(floodedRoute.floodedSegments > 0 || floodedRoute.blockedSegments > 0);
  assert.ok(Boolean(floodedRoute.warningReason));
});

// ---------------------------------------------------------------------------
// Helpers for synthetic OSM fixtures. Coordinates are local metres converted around ORIGIN.
// ---------------------------------------------------------------------------
const ORIGIN = { lat: 3.0257, lon: 101.5391 };
const META = { id: 't', name: 'T', region: 'R', country: 'MY', center: ORIGIN, radiusMeters: 250 };
const M_PER_DEG = 111320;
const toLatLon = (x: number, z: number) => ({
  lat: ORIGIN.lat - z / M_PER_DEG,
  lon: ORIGIN.lon + x / (M_PER_DEG * Math.cos((ORIGIN.lat * Math.PI) / 180)),
});
type El = import('./osmParser').OverpassResponse['elements'][number];
function square(id: number, cx: number, cz: number, half: number, tags: Record<string, string>): El {
  const ring = [
    [cx - half, cz - half],
    [cx + half, cz - half],
    [cx + half, cz + half],
    [cx - half, cz + half],
    [cx - half, cz - half],
  ];
  return { type: 'way', id, tags, geometry: ring.map(([x, z]) => toLatLon(x, z)) };
}
function road(id: number, nodes: number[], pts: Array<[number, number]>, name = `Road ${id}`): El {
  return { type: 'way', id, nodes, tags: { highway: 'residential', name }, geometry: pts.map(([x, z]) => toLatLon(x, z)) };
}
const parse = (elements: El[]) => parseOverpassToEnvironment({ elements }, META);

test('ordinary buildings are never promoted or invented as shelters', () => {
  const elements: El[] = [
    square(1, 0, 0, 10, { building: 'retail', name: 'Mydin Shopping Centre' }),
    square(2, 40, 0, 10, { building: 'yes', name: 'Dental Center' }),
    square(3, 80, 0, 10, { building: 'commercial', name: 'Grand Hall Banquet' }),
    ...Array.from({ length: 8 }, (_, i) => square(10 + i, -60 - i * 30, 60, 12, { building: 'house' })),
    // A school point that is not inside any building must not claim a nearby one.
    { type: 'node', id: 99, ...toLatLon(0, 25), tags: { amenity: 'school', name: 'SK Nearby' } },
    // amenity=shelter is usually a bus or rain shelter in OSM.
    { type: 'node', id: 98, ...toLatLon(40, 0), tags: { amenity: 'shelter' } },
  ];
  const env = parse(elements);
  assert.equal(env.reliefCentres.length, 0);
  assert.ok(env.buildings.every((b) => b.kind !== 'relief_centre'));
});

test('tagged public buildings become candidate shelters without capacity or elevation boosts', () => {
  const env = parse([
    { type: 'way', id: 500, tags: { waterway: 'river', name: 'Sungai Ujian' }, geometry: [toLatLon(-200, 10), toLatLon(200, 10)] },
    square(1, 0, 0, 15, { building: 'yes' }),
    { type: 'node', id: 7, ...toLatLon(1, 1), tags: { amenity: 'community_centre', name: 'Dewan Orang Ramai' } },
    square(2, 60, 0, 15, { building: 'mosque' }),
  ]);
  assert.equal(env.reliefCentres.length, 2);
  for (const s of env.reliefCentres) {
    const building = env.buildings.find((b) => b.id === s.buildingId)!;
    assert.match(s.shelterType, /not a designated PPS/);
    assert.ok(!/\(PPS\)/.test(s.name));
    assert.equal(s.elevation, building.groundElevation, 'shelter elevation must not be raised');
    assert.ok(!('capacity' in s));
    assert.ok(!('capacity' in building));
  }
  assert.ok(env.reliefCentres.some((s) => s.name === 'Dewan Orang Ramai'));
  assert.ok(env.reliefCentres.some((s) => s.name === 'Unnamed place of worship'));
});

test('terrain is flagged as estimated and is flat when no waterway is mapped', () => {
  const flat = parse([square(1, 0, 0, 10, { building: 'house' }), square(2, 150, 150, 10, { building: 'house' })]);
  assert.deepEqual(flat.terrain, { source: 'estimated', method: 'flat-default' });
  assert.equal(new Set(flat.buildings.map((b) => b.groundElevation)).size, 1);
  const river = parse([
    { type: 'way', id: 500, tags: { waterway: 'river' }, geometry: [toLatLon(-200, 0), toLatLon(200, 0)] },
    square(1, 0, 20, 5, { building: 'house' }),
    square(2, 0, 200, 5, { building: 'house' }),
  ]);
  assert.equal(river.terrain.method, 'waterway-distance');
  const [near, far] = ['bldg-1', 'bldg-2'].map((id) => river.buildings.find((b) => b.id === id)!.groundElevation);
  assert.ok(far > near);
  for (const c of CURATED_LOCATIONS) assert.equal(c.terrain.source, 'estimated');
});

test('OSM roads connect only through shared node IDs', () => {
  const shelterTags = { building: 'school', name: 'SK Ujian' };
  // Road A runs west-east; road B runs north-south and crosses it with no shared node (a bridge).
  const crossing = parse([
    road(1, [1, 2], [[-150, 0], [150, 0]]),
    road(2, [3, 4], [[0, -150], [0, 150]]),
    square(9, 0, 170, 12, shelterTags),
  ]);
  crossing.homePoint = { x: -150, z: 5 };
  const calm = createInitialDisasterState(crossing, 'calm');
  assert.equal(evaluateEvacuationRoute(crossing, crossing.reliefCentres[0], calm).status, 'no_connected_route');

  // Road ends 20 m apart: previously bridged by a synthetic 30 m connector.
  const gap = parse([
    road(1, [1, 2], [[-150, 0], [-10, 0]]),
    road(2, [3, 4], [[10, 0], [150, 0]]),
    square(9, 150, 25, 12, shelterTags),
  ]);
  gap.homePoint = { x: -150, z: 5 };
  const gapRoute = evaluateEvacuationRoute(gap, gap.reliefCentres[0], createInitialDisasterState(gap, 'calm'));
  assert.equal(gapRoute.status, 'no_connected_route');
  assert.deepEqual(gapRoute.path, []);
  assert.equal(gapRoute.distanceMeters, null);

  // Same geometry, but the roads share node 2 at the junction.
  const joined = parse([
    road(1, [1, 2], [[-150, 0], [0, 0]]),
    road(2, [2, 4], [[0, 0], [150, 0]]),
    square(9, 150, 25, 12, shelterTags),
  ]);
  joined.homePoint = { x: -150, z: 5 };
  const route = evaluateEvacuationRoute(joined, joined.reliefCentres[0], createInitialDisasterState(joined, 'calm'));
  assert.equal(route.status, 'clear');
  assert.equal(route.reachable, true);
  assert.ok(route.path.length >= 3);
});

test('missing roads or distant access never produce a straight-line route', () => {
  const base = CURATED_LOCATIONS[0];
  const calm = createInitialDisasterState(base, 'calm');
  const noRoads: GeoEnvironment = { ...base, roads: [] };
  const none = evaluateEvacuationRoute(noRoads, base.reliefCentres[0], calm);
  assert.equal(none.status, 'no_road_access');
  assert.equal(none.reachable, false);
  assert.deepEqual(none.path, []);
  assert.equal(none.distanceMeters, null);

  const farHome: GeoEnvironment = { ...base, homePoint: { x: 5000, z: 5000 } };
  const far = evaluateEvacuationRoute(farHome, base.reliefCentres[0], calm);
  assert.equal(far.status, 'no_road_access');
  assert.match(far.warningReason ?? '', new RegExp(`${MAX_ROAD_ACCESS_M}m`));
  assert.deepEqual(far.path, []);
});

test('every curated shelter has a connected road route in calm conditions', () => {
  for (const env of CURATED_LOCATIONS) {
    const routes = evaluateAllReliefRoutes(env, createInitialDisasterState(env, 'calm'));
    for (const r of routes) assert.equal(r.status, 'clear', `${env.id} / ${r.shelterId}: ${r.warningReason}`);
  }
});

test('curated shelters carry no PPS labels or capacities', () => {
  for (const env of CURATED_LOCATIONS) {
    for (const s of env.reliefCentres) {
      assert.ok(!/\(PPS\)/.test(s.name), s.name);
      assert.match(s.shelterType, /not a designated PPS/);
      assert.ok(!('capacity' in s));
    }
  }
});

test('withJunctionKeys joins crossing curated roads at a shared point', () => {
  const roads: Omit<RoadFeature, 'elevation'>[] = [
    { id: 'a', name: 'A', roadClass: 'residential', width: 6, points: [{ x: -10, z: 0 }, { x: 10, z: 0 }] },
    { id: 'b', name: 'B', roadClass: 'residential', width: 6, points: [{ x: 0, z: -10 }, { x: 0, z: 10 }] },
    { id: 'c', name: 'C', roadClass: 'residential', width: 6, points: [{ x: 20, z: 5 }, { x: 30, z: 5 }] },
  ];
  const [a, b, c] = withJunctionKeys(roads);
  assert.equal(a.points.length, 3);
  assert.equal(b.points.length, 3);
  assert.equal(a.nodeKeys![1], b.nodeKeys![1]);
  assert.equal(c.points.length, 2, 'a road that touches nothing gains no junction');
});

test('disrupted routes still follow roads and report their hazards', () => {
  const env = CURATED_LOCATIONS[0];
  const surge = createInitialDisasterState(env, 'monsoon_surge');
  const routes = evaluateAllReliefRoutes(env, surge);
  for (const r of routes) {
    if (r.status === 'disrupted') {
      assert.ok(r.floodedSegments + r.blockedSegments > 0);
      assert.ok(r.path.length >= 2);
    }
  }
});
