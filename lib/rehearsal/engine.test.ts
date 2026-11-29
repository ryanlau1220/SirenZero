import test from 'node:test';
import assert from 'node:assert/strict';
import { CURATED_LOCATIONS } from '../geospatial/presets';
import { createGuidedFallback } from './guidedFallback';
import { partialJsonString, readRehearsalStream } from './stream';
import {
  applySceneDirective,
  countExposedBuildings,
  createInitialDisasterState,
  sortPreparednessGaps,
} from './engine';

test('guided fallback supplies a usable scenario and an explicitly non-AI report', () => {
  const base = {
    locationContext: { name: 'Example', majorRoads: ['Example Road'] },
    profile: { householdSize: 2, hasElderlyOrChildren: true, transportMode: 'car' as const, hasEmergencyKit: false },
    history: [],
  };
  const step = createGuidedFallback({ ...base, action: 'start' });
  assert.ok('choices' in step && step.choices.length > 0);
  const report = createGuidedFallback({ ...base, action: 'report' });
  assert.ok('readinessSummary' in report && report.readinessSummary.includes('not an AI assessment'));
  assert.ok('gaps' in report && report.gaps.length === 0);
});

test('streaming previews decode incomplete JSON safely', () => {
  assert.equal(partialJsonString('{"narrative":"Rain is rising', 'narrative'), 'Rain is rising');
  assert.equal(partialJsonString('{"narrative":"Line\\nnext\\u00', 'narrative'), 'Line\nnext');
  assert.equal(partialJsonString('{"choices":[]}', 'narrative'), '');
});

test('SSE decoder handles split frames and multibyte text', async () => {
  const bytes = new TextEncoder().encode('event: preview\ndata: {"text":"Hujan café"}\n\nevent: result\ndata: {"source":"guided"}\n\n');
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3));
      controller.close();
    },
  });
  const events: Array<{ event: string; data: unknown }> = [];
  await readRehearsalStream(stream, (event) => events.push(event));
  assert.deepEqual(events, [
    { event: 'preview', data: { text: 'Hujan café' } },
    { event: 'result', data: { source: 'guided' } },
  ]);
});

test('applySceneDirective clamps flood depth and blocks named roads', () => {
  const env = CURATED_LOCATIONS[0];
  const initial = createInitialDisasterState(env, 'calm');

  const updated = applySceneDirective(initial, env, {
    floodDepthDelta: 1.4,
    blockRoadName: 'Persiaran Budiman',
    rainIntensity: 0.9,
    highlightShelterId: 'pps-dewan-mbsa',
  });

  assert.equal(updated.floodDepth, 1.4);
  assert.equal(updated.rainIntensity, 0.9);
  assert.equal(updated.blockedRoadIds.includes('persiaran-budiman'), true);
  assert.equal(updated.highlightedShelterId, 'pps-dewan-mbsa');
  assert.equal(updated.scenario, 'monsoon_surge');

  const clamped = applySceneDirective(updated, env, { setFloodDepth: 9.5 });
  assert.equal(clamped.floodDepth, 2.5);
});

test('countExposedBuildings increases monotonically with flood depth', () => {
  const env = CURATED_LOCATIONS[0];
  const dry = countExposedBuildings(env, 0);
  const mid = countExposedBuildings(env, 1.2);
  const severe = countExposedBuildings(env, 2.2);

  assert.equal(dry.exposedBuildings, 0);
  assert.ok(mid.exposedBuildings > dry.exposedBuildings);
  assert.ok(severe.exposedBuildings >= mid.exposedBuildings);
  assert.ok(mid.dryShelters >= 1);
});

test('sortPreparednessGaps orders High before Medium before Low', () => {
  const sorted = sortPreparednessGaps([
    { category: 'Timing', severity: 'Low', finding: 'a', actionItem: 'b' },
    { category: 'Route Awareness', severity: 'High', finding: 'c', actionItem: 'd' },
    { category: 'Shelter Knowledge', severity: 'Medium', finding: 'e', actionItem: 'f' },
  ]);

  assert.deepEqual(
    sorted.map((g) => g.severity),
    ['High', 'Medium', 'Low']
  );
});
