import test from 'node:test';
import assert from 'node:assert/strict';
import { rehearsalRequestSchema, reportResponseSchema, stepResponseSchema } from './schemas';

const context = { majorRoads: ['Persiaran Budiman'], shelterIds: ['shelter-1'] };
const validStep = {
  alertLevel: 'Warning',
  sirenTitle: 'Hypothetical flood warning',
  critique: '',
  consequence: '',
  narrative: 'Imagine water rising near your street. What do you do first?',
  choices: [
    { id: 'a', label: 'Pack the grab bag now', detail: 'Takes ten minutes.' },
    { id: 'b', label: 'Check official updates', detail: 'May delay leaving.' },
    { id: 'c', label: 'Move the car uphill', detail: 'Roads may be crowded.' },
  ],
  sceneDirective: { setFloodDepth: 0.8, blockRoadName: '', highlightShelterId: 'shelter-1', rainIntensity: 0.6 },
};

test('a well-formed step response passes validation', () => {
  assert.equal(stepResponseSchema(context).safeParse(validStep).success, true);
});

test('step responses with invalid structure or values are rejected', () => {
  const schema = stepResponseSchema(context);
  const cases: Array<[string, unknown]> = [
    ['unknown alert level', { ...validStep, alertLevel: 'Extreme' }],
    ['two choices', { ...validStep, choices: validStep.choices.slice(0, 2) }],
    ['duplicate choice ids', { ...validStep, choices: validStep.choices.map((c) => ({ ...c, id: 'same' })) }],
    ['empty narrative', { ...validStep, narrative: '   ' }],
    ['flood depth out of range', { ...validStep, sceneDirective: { ...validStep.sceneDirective, setFloodDepth: 9 } }],
    ['rain out of range', { ...validStep, sceneDirective: { ...validStep.sceneDirective, rainIntensity: -1 } }],
    ['road not supplied', { ...validStep, sceneDirective: { ...validStep.sceneDirective, blockRoadName: 'Jalan Lain' } }],
    ['shelter not supplied', { ...validStep, sceneDirective: { ...validStep.sceneDirective, highlightShelterId: 'pps-9' } }],
    ['missing directive', { ...validStep, sceneDirective: undefined }],
    ['oversized narrative', { ...validStep, narrative: 'x'.repeat(5000) }],
  ];
  for (const [label, value] of cases) {
    assert.equal(schema.safeParse(value).success, false, label);
  }
});

test('report responses must use the documented categories and severities', () => {
  const report = {
    readinessSummary: 'You acted early but forgot medication.',
    strengths: ['Left early'],
    gaps: [{ category: 'Timing', severity: 'High', finding: 'Waited for water.', actionItem: 'Agree a trigger.' }],
    householdChecklist: ['Pack medication'],
  };
  assert.equal(reportResponseSchema.safeParse(report).success, true);
  const badCategory = { ...report, gaps: [{ ...report.gaps[0], category: 'Luck' }] };
  assert.equal(reportResponseSchema.safeParse(badCategory).success, false);
  const badSeverity = { ...report, gaps: [{ ...report.gaps[0], severity: 'Critical' }] };
  assert.equal(reportResponseSchema.safeParse(badSeverity).success, false);
});

test('rehearsal requests are bounded before reaching the prompt', () => {
  const request = {
    action: 'respond',
    locationContext: {
      name: 'Taman Sri Muda',
      region: 'Shah Alam',
      homeLabel: 'Home',
      waterways: [],
      majorRoads: ['Persiaran Budiman'],
      reliefCentres: [{ id: 'shelter-1', name: 'SK Taman Sri Muda' }],
      exposedBuildings: 3,
      floodedRoads: 1,
      nearestRouteSummary: 'Simulated route: 300m',
    },
    disasterState: {
      scenario: 'calm',
      floodDepth: 0,
      rainIntensity: 0,
      trafficDensity: 0.65,
      blockedRoadIds: [],
      blockages: [],
      highlightedShelterId: null,
    },
    profile: { householdSize: 3, hasElderlyOrChildren: true, transportMode: 'car', hasEmergencyKit: false },
    scenarioTheme: 'Rapid Monsoon Flash Flood',
    history: [{ id: 'u1', stepNumber: 1, role: 'user', narrative: 'Leave now', extra: 'stripped' }],
    userDecision: 'Leave now',
  };
  const parsed = rehearsalRequestSchema.safeParse(request);
  assert.equal(parsed.success, true);
  assert.ok(parsed.success && !('extra' in parsed.data.history[0]));
  assert.equal(rehearsalRequestSchema.safeParse({ ...request, userDecision: 'x'.repeat(501) }).success, false);
  assert.equal(rehearsalRequestSchema.safeParse({ ...request, action: 'delete' }).success, false);
  assert.equal(
    rehearsalRequestSchema.safeParse({ ...request, history: Array.from({ length: 50 }, () => request.history[0]) }).success,
    false
  );
});
