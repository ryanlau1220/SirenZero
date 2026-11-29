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
import { evaluateAllReliefRoutes, evaluateEvacuationRoute } from './routing';
import { createInitialDisasterState } from '../rehearsal/engine';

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
  assert.ok(sriMuda.reliefCentres.length >= 3, 'Preset should include multiple PPS relief centres');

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
