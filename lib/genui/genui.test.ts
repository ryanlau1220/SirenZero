import test from 'node:test';
import assert from 'node:assert/strict';
import { CURATED_LOCATIONS } from '../geospatial/presets';
import { evaluateAllReliefRoutes } from '../geospatial/routing';
import { createInitialDisasterState, applySceneDirective, countExposedBuildings } from '../rehearsal/engine';
import { createGuidedFallback } from '../rehearsal/guidedFallback';
import { finalizeRehearsalResult, majorRoadNames } from '../rehearsal/response';
import { partialJsonArrayItems } from '../rehearsal/stream';
import { composeChecklistDecision, resolveAction } from './actions';
import { buildSurfaceSchema } from './agent';
import { GENUI_CATALOG_ID, PHASE_COMPONENTS, type GenUIContext, type GenUIComponent } from './catalog';
import { ROUTE_STATUS_TEXT, readMetric, type SimulationSnapshot } from './metrics';
import { cleanText, normalizeChoices, parseSurface, toWireSurface, withoutMeasurements } from './validate';

const ctx: GenUIContext = {
  phase: 'step',
  choiceIds: ['a', 'b', 'c'],
  shelterIds: ['shelter-sk-sri-muda', 'shelter-dewan-mbsa'],
  roadNames: ['Persiaran Budiman', 'Jalan Makmur 25/64'],
  decisionTurns: [1],
};

const choices = [
  { id: 'a', label: 'Pack medicines and documents now', detail: '' },
  { id: 'b', label: 'Move the car to a higher street', detail: '' },
  { id: 'c', label: 'Walk to the simulated shelter', detail: '' },
];

const fullSurface = {
  components: [
    { id: 'metrics', component: { SimulationMetrics: { title: 'Readings', metrics: ['flood_depth', 'route_status', 'bogus'], shelterId: 'shelter-dewan-mbsa', why: 'Water and route status shape the next move.' } } },
    {
      id: 'tree',
      component: {
        DecisionTree: {
          title: 'Road blocked',
          nodes: [
            { id: 'q', parentId: '', label: 'Persiaran Budiman is blocked. What now?', detail: '', tone: 'caution', choiceId: 'a' },
            { id: 'o1', parentId: 'q', label: 'Detour by car', detail: '', tone: 'caution', choiceId: 'b' },
            { id: 'o2', parentId: 'q', label: 'Walk instead', detail: '', tone: 'neutral', choiceId: 'zzz' },
            { id: 'r1', parentId: 'o1', label: 'Queues near the junction', detail: '', tone: 'critical', choiceId: '' },
            { id: 'x1', parentId: 'x2', label: 'Cycle member', detail: '', tone: 'neutral', choiceId: '' },
            { id: 'x2', parentId: 'x1', label: 'Cycle member', detail: '', tone: 'neutral', choiceId: '' },
          ],
        },
      },
    },
    {
      id: 'compare',
      component: {
        ComparisonCard: {
          title: 'Shelters',
          criteria: ['Time', 'Water exposure'],
          options: [
            { id: 'one', label: 'SK Taman Sri Muda', choiceId: 'c', shelterId: 'shelter-sk-sri-muda', assessments: [{ level: 'strength', note: 'Closer' }, { level: 'concern', note: 'Low street' }] },
            { id: 'two', label: 'Dewan MBSA', choiceId: '', shelterId: 'unknown-shelter', assessments: [{ level: 'tradeoff', note: '' }] },
          ],
        },
      },
    },
    {
      id: 'checklist',
      component: {
        InteractiveChecklist: {
          title: 'Before you go',
          items: [
            { id: 'meds', label: 'Pack medicines', detail: 'An elderly relative takes daily medication.' },
            { id: 'docs', label: 'Bag documents', detail: '' },
          ],
          allowSubmit: true,
        },
      },
    },
  ],
};

test('parseSurface accepts catalog components and is stable through the wire format', () => {
  const { components, issues } = parseSurface(fullSurface, ctx);
  assert.deepEqual(components.map((c) => c.type), ['SimulationMetrics', 'DecisionTree', 'ComparisonCard']);
  assert.ok(issues.includes('too_many_components'), 'at most three visual aids per surface');
  const again = parseSurface(toWireSurface(components), ctx);
  assert.deepEqual(again.components, components);
  assert.deepEqual(again.issues, []);
  assert.ok(issues.length > 1, 'unknown references are reported');
  assert.equal(toWireSurface(components).catalogId, GENUI_CATALOG_ID);
  const checklist = parseSurface({ components: [fullSurface.components[3]] }, ctx).components;
  assert.deepEqual(parseSurface(toWireSurface(checklist), ctx).components, checklist);
});

test('references are checked against supplied facts', () => {
  const { components } = parseSurface(fullSurface, ctx);
  const metrics = components[0] as Extract<GenUIComponent, { type: 'SimulationMetrics' }>;
  assert.deepEqual(metrics.metrics, ['flood_depth', 'route_status']);
  const tree = components[1] as Extract<GenUIComponent, { type: 'DecisionTree' }>;
  assert.deepEqual(tree.nodes.map((n) => n.id), ['q', 'o1', 'o2', 'r1'], 'cyclic nodes unreachable from the root are dropped');
  assert.equal(tree.nodes[0].choiceId, null, 'the root question never links a choice');
  assert.equal(tree.nodes[2].choiceId, null, 'unknown choice ids are unlinked');
  const compare = components[2] as Extract<GenUIComponent, { type: 'ComparisonCard' }>;
  assert.equal(compare.options[1].shelterId, null);
  assert.deepEqual(compare.options[1].assessments, [{ level: 'tradeoff', note: '' }, null]);
});

test('unknown components, markup and code never survive validation', () => {
  const { components, issues } = parseSurface({
    components: [
      { id: 'evil', component: { Script: { code: 'alert(1)' } } },
      { id: 'html', component: { InteractiveChecklist: { title: '<img src=x onerror=alert(1)>Plan **now**', items: [{ id: '<b>', label: '<script>alert(1)</script>Charge phones', detail: '\u202eevil' }, { id: 'b', label: 'Check on neighbours', detail: '' }], allowSubmit: false } } },
    ],
  }, ctx);
  assert.deepEqual(issues.slice(0, 1), ['unknown_component']);
  assert.equal(components.length, 1);
  const checklist = components[0] as Extract<GenUIComponent, { type: 'InteractiveChecklist' }>;
  assert.equal(checklist.title, 'Plan now');
  assert.equal(checklist.items[0].label, 'alert(1) Charge phones');
  assert.equal(checklist.items[0].id, 'b', 'ids are reduced to safe characters');
  assert.equal(checklist.items[1].id, 'b-2');
  assert.equal(checklist.items[0].detail, 'evil');
  assert.ok(!JSON.stringify(components).includes('<'));
  assert.deepEqual(parseSurface({ catalogId: 'other/v9', components: fullSurface.components }, ctx).components, []);
});

test('model text may not state depths or distances', () => {
  const { components } = parseSurface({
    components: [
      { id: 'flow', component: { FlowDiagram: { title: 'Leave now', steps: [
        { id: 's1', label: 'Wade through 0.5 m water', detail: '', status: 'now', mapFocus: { kind: 'none', ref: '' } },
        { id: 's2', label: 'Leave within 15 minutes', detail: 'The hall is 600 metres away.', status: 'next', mapFocus: { kind: 'road', ref: 'persiaran budiman' } },
        { id: 's3', label: 'Check on neighbours', detail: '', status: 'next', mapFocus: { kind: 'road', ref: 'Made-up Road' } },
      ] } } },
    ],
  }, ctx);
  const flow = components[0] as Extract<GenUIComponent, { type: 'FlowDiagram' }>;
  assert.deepEqual(flow.steps.map((s) => s.label), ['Wade through water', 'Leave within 15 minutes', 'Check on neighbours']);
  assert.equal(flow.steps[1].detail, '', 'text that no longer stands alone is dropped');
  assert.deepEqual(flow.steps[1].focus, { kind: 'road', roadName: 'Persiaran Budiman' });
  assert.equal(flow.steps[2].focus, null);
  assert.equal(JSON.stringify(components).match(/\d\s?m\b/), null);

  assert.equal(withoutMeasurements('Water rises to 1.4m'), 'Water rises');
  assert.equal(withoutMeasurements('1.4 m of water floods the street'), 'Water floods the street');
  assert.equal(withoutMeasurements('1.25–1.85m surge on Jalan Makmur'), 'Surge on Jalan Makmur');
  assert.equal(withoutMeasurements('Water 0.8 m deep at the junction'), 'Water at the junction');
  assert.equal(withoutMeasurements('Floodwater reaches 1.4 m'), '');
  assert.equal(withoutMeasurements('Jalan Sri Muda 25/1 congested'), 'Jalan Sri Muda 25/1 congested');
});

test('a measurement in one timeline event no longer discards the whole timeline', () => {
  const { components, issues } = parseSurface({ components: [
    { id: 't', component: { ScenarioTimeline: { title: 'So far', events: [
      { id: 'e1', timeLabel: 'Turn 1', label: 'Warning issued', detail: 'Packed early.', kind: 'decision', decisionTurn: 1 },
      { id: 'e2', timeLabel: 'Now', label: 'Water rises to 1.4 m', detail: '', kind: 'escalation', decisionTurn: 0 },
    ] } } },
  ] }, ctx);
  const timeline = components[0] as Extract<GenUIComponent, { type: 'ScenarioTimeline' }>;
  assert.deepEqual(timeline.events.map((e) => e.label), ['Warning issued', 'Water rises']);
  assert.ok(issues.includes('ScenarioTimeline.event.label:measurement_removed'));
  assert.deepEqual(parseSurface(toWireSurface(components), ctx).components, components);
});

test('phase rules, limits and recorded decisions are enforced', () => {
  const report = parseSurface(fullSurface, { ...ctx, phase: 'report', choiceIds: [] });
  assert.deepEqual(report.components.map((c) => c.type), ['SimulationMetrics', 'ComparisonCard']);
  assert.ok(report.issues.includes('not_in_phase:DecisionTree'));
  assert.ok(!PHASE_COMPONENTS.report.includes('DecisionCards'));

  const timeline = parseSurface({ components: [
    { id: 't', component: { ScenarioTimeline: { title: 'So far', events: [
      { id: 'e1', timeLabel: 'Turn 1', label: '', detail: 'Packed early.', kind: 'decision', decisionTurn: 1 },
      { id: 'e2', timeLabel: 'Turn 2', label: '', detail: 'Invented.', kind: 'decision', decisionTurn: 2 },
      { id: 'e3', timeLabel: 'Now', label: 'Water reaches the porch', detail: '', kind: 'escalation', decisionTurn: 0 },
    ] } } },
    { id: 't2', component: { ScenarioTimeline: { title: 'Duplicate', events: [] } } },
  ] }, ctx);
  const events = (timeline.components[0] as Extract<GenUIComponent, { type: 'ScenarioTimeline' }>).events;
  assert.deepEqual(events.map((e) => [e.kind, e.decisionTurn]), [['decision', 1], ['escalation', null]]);
  assert.ok(timeline.issues.includes('ScenarioTimeline.event:unrecorded_decision'));
  assert.ok(timeline.issues.includes('duplicate_type:ScenarioTimeline'));

  const many = parseSurface({ components: [...fullSurface.components, { id: 'cards', component: { DecisionCards: { title: '', cards: [{ choiceId: 'a', gains: 'Keeps medicines with you.', risks: 'Takes time.', factors: ['supplies', 'nope'] }] } } }] }, ctx);
  assert.deepEqual(many.components.map((c) => c.type), ['SimulationMetrics', 'DecisionTree', 'ComparisonCard', 'DecisionCards']);
  assert.ok(many.issues.includes('too_many_components'));
});

test('actions resolve only to offered, currently allowed decisions and scene updates', () => {
  const [metrics, tree, compare] = parseSurface(fullSurface, ctx).components;
  const [checklist] = parseSurface({ components: [fullSurface.components[3]] }, ctx).components;
  const open = { decisionsOpen: true, choices, shelterIds: ctx.shelterIds, roadNames: ctx.roadNames };

  assert.deepEqual(resolveAction(tree, { type: 'submit_choice', choiceId: 'b' }, open), { kind: 'decision', text: choices[1].label, source: 'DecisionTree' });
  assert.equal(resolveAction(tree, { type: 'submit_choice', choiceId: 'c' }, open), null, 'the tree does not offer choice c');
  assert.equal(resolveAction(tree, { type: 'submit_choice', choiceId: 'b' }, { ...open, decisionsOpen: false }), null);
  assert.deepEqual(
    resolveAction(checklist, { type: 'submit_checklist', itemIds: ['docs', 'injected'] }, open),
    { kind: 'decision', text: composeChecklistDecision(['Bag documents']), source: 'InteractiveChecklist' }
  );
  assert.equal(resolveAction(checklist, { type: 'submit_checklist', itemIds: [] }, open), null);
  assert.deepEqual(
    resolveAction(compare, { type: 'map_focus', focus: { kind: 'shelter', shelterId: 'shelter-sk-sri-muda' } }, open),
    { kind: 'scene', focus: { kind: 'shelter', shelterId: 'shelter-sk-sri-muda' } }
  );
  assert.equal(resolveAction(compare, { type: 'map_focus', focus: { kind: 'shelter', shelterId: 'shelter-dewan-mbsa' } }, open), null);
  assert.equal(resolveAction(metrics, { type: 'map_focus', focus: { kind: 'shelter', shelterId: 'shelter-dewan-mbsa' } }, { ...open, shelterIds: [] }), null);
  assert.equal(resolveAction(undefined, { type: 'map_focus', focus: { kind: 'home' } }, open), null);
});

test('simulation metrics come from deterministic state, not the model', () => {
  const env = CURATED_LOCATIONS[0];
  const state = applySceneDirective(createInitialDisasterState(env, 'calm'), env, { setFloodDepth: 1.2, blockRoadName: 'Persiaran Budiman', rainIntensity: 0.8 });
  const routes = evaluateAllReliefRoutes(env, state);
  const exposure = countExposedBuildings(env, state.floodDepth);
  const snapshot: SimulationSnapshot = {
    floodDepth: state.floodDepth,
    rainIntensity: state.rainIntensity,
    trafficDensity: state.trafficDensity,
    blockedRoads: state.blockages.length,
    exposedBuildings: exposure.exposedBuildings,
    floodedRoads: exposure.floodedRoads,
    routes,
    highlightedShelterId: state.highlightedShelterId,
  };
  assert.equal(readMetric('flood_depth', snapshot, null).value, '1.20 m');
  assert.equal(readMetric('rain_intensity', snapshot, null).value, 'Heavy');
  assert.equal(readMetric('blocked_roads', snapshot, null).value, '1');
  assert.equal(readMetric('exposed_buildings', snapshot, null).value, String(exposure.exposedBuildings));
  const route = routes.find((r) => r.shelterId === 'shelter-dewan-mbsa')!;
  assert.equal(readMetric('route_walk_time', snapshot, 'shelter-dewan-mbsa').value, `${route.estimatedMinutesWalk} min`);
  assert.equal(readMetric('route_status', snapshot, 'shelter-dewan-mbsa').value, ROUTE_STATUS_TEXT[route.status]);
  assert.equal(readMetric('route_distance', snapshot, 'missing').value, 'No mapped route');
});

test('streamed components are extracted as soon as each one is complete', () => {
  const head = '{"narrative":"Brace {for} \\"rain\\"","ui":{"components":[{"id":"a","component":{"SimulationMetrics":{"title":"x","metrics":["flood_depth"]}}},{"id":"b","component":{"Flow';
  assert.deepEqual(partialJsonArrayItems(head, ['ui', 'components']), [
    { id: 'a', component: { SimulationMetrics: { title: 'x', metrics: ['flood_depth'] } } },
  ]);
  assert.deepEqual(partialJsonArrayItems('{"choices":[{"ui":{"components":[{"id":"z"}]}}],"ui":{"compo', ['ui', 'components']), []);
  assert.equal(partialJsonArrayItems(`${head}Diagram":{}}}]}}`, ['ui', 'components']).length, 2);
});

test('results are finalized with clean choice ids and validated surfaces', () => {
  const env = CURATED_LOCATIONS[0];
  const request = {
    action: 'respond' as const,
    locationContext: { reliefCentres: env.reliefCentres.map((s) => ({ id: s.id })), majorRoads: majorRoadNames(env) },
    history: [{ id: 'u1', stepNumber: 1, role: 'user' as const, narrative: 'Packed', selectedChoiceLabel: 'Packed' }],
  };
  const { result, issues } = finalizeRehearsalResult(request, {
    narrative: 'x',
    choices: [{ id: 'A', label: 'One', detail: '' }, { id: 'a', label: 'Two', detail: '' }, { label: 'Three' }],
    ui: { components: [{ id: 'cards', component: { DecisionCards: { title: 'T', cards: [{ choiceId: 'a-2', gains: 'g', risks: 'r', factors: [] }, { choiceId: 'q', gains: 'g', risks: 'r', factors: [] }] } } }] },
  });
  assert.deepEqual((result.choices as Array<{ id: string }>).map((c) => c.id), ['a', 'a-2', 'option-3']);
  const cards = parseSurface(result.ui, { ...ctx, choiceIds: ['a', 'a-2', 'option-3'] }).components[0];
  assert.equal(cards.type, 'DecisionCards');
  assert.ok(issues.includes('DecisionCards.card:unknown_choice'));
  assert.equal(finalizeRehearsalResult(request, { narrative: 'x', choices: [], ui: { components: [] } }).result.ui, undefined);
  assert.deepEqual(normalizeChoices('nope'), []);
});

test('guided fallback surfaces render from the same validated catalog', () => {
  const env = CURATED_LOCATIONS[0];
  const profile = { householdSize: 2, hasElderlyOrChildren: true, transportMode: 'on_foot' as const, hasEmergencyKit: false };
  for (const [action, agentTurns] of [['start', 0], ['respond', 1], ['respond', 2]] as const) {
    const history = Array.from({ length: agentTurns }, (_, i) => ({ id: `a${i}`, stepNumber: i + 1, role: 'agent' as const, narrative: '' }));
    const request = { action, locationContext: { name: env.name, majorRoads: majorRoadNames(env), reliefCentres: env.reliefCentres }, profile, history };
    const finalized = finalizeRehearsalResult(request, createGuidedFallback(request));
    assert.deepEqual(finalized.issues, []);
    const surface = parseSurface(finalized.result.ui, { ...ctx, choiceIds: ['check', 'prepare', 'contact'] });
    assert.ok(surface.components.length >= 2);
  }
});

test('Gemini schema is generated from the phase catalog', () => {
  const step = buildSurfaceSchema('step');
  const report = buildSurfaceSchema('report');
  const types = (schema: typeof step) => Object.keys(schema.properties!.components.items!.properties!.component.properties!);
  assert.deepEqual(types(step), [...PHASE_COMPONENTS.step]);
  assert.deepEqual(types(report), [...PHASE_COMPONENTS.report]);
  const visit = (schema: typeof step): void => {
    for (const key of schema.required ?? []) assert.ok(schema.properties?.[key], `required ${key} is defined`);
    Object.values(schema.properties ?? {}).forEach(visit);
    if (schema.items) visit(schema.items);
  };
  visit(step);
  assert.equal(cleanText('  a\n\tb  ', 10), 'a b');
  assert.equal(cleanText('x'.repeat(30), 10).length, 10);
});
