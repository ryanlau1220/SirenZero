import { toWireSurface } from '../genui/validate';
import type { GenUIComponent, GenUIWireSurface } from '../genui/catalog';
import type { HouseholdProfile, RehearsalReport, RehearsalTurn, SceneDirective } from '../geospatial/types';

export interface GuidedRequest {
  action: 'start' | 'respond' | 'report';
  locationContext: { name: string; majorRoads: string[] };
  profile: HouseholdProfile;
  history: ReadonlyArray<Pick<RehearsalTurn, 'role'>>;
}

/** Prewritten, general visual aids. They do not assess the resident's decisions. */
function guidedSurface(turn: number, profile: HouseholdProfile): GenUIWireSurface {
  const conditions: GenUIComponent = {
    id: 'guided-conditions',
    type: 'SimulationMetrics',
    title: 'Simulated conditions',
    metrics: turn === 1 ? ['flood_depth', 'rain_intensity', 'route_status'] : ['flood_depth', 'blocked_roads', 'route_status'],
    shelterId: null,
    why: 'These readings come from the simulation and change as the scenario develops.',
  };
  if (turn === 2) {
    return toWireSurface([
      conditions,
      {
        id: 'guided-order',
        type: 'FlowDiagram',
        title: 'A general order of actions',
        steps: [
          { id: 'informed', label: 'Check official updates', detail: 'Rely on official channels, not rumours.', status: 'now', focus: null },
          { id: 'people', label: 'Agree who needs help', detail: 'Consider anyone with limited mobility or medication needs.', status: 'next', focus: null },
          { id: 'water', label: 'Avoid floodwater on any route', detail: 'Moving water can hide hazards.', status: 'next', focus: { kind: 'river' } },
          { id: 'early', label: 'Move early if advised', detail: 'Leaving early avoids decisions under pressure.', status: 'next', focus: null },
        ],
      },
    ]);
  }
  const items =
    turn === 1
      ? [
          'Check official warnings together',
          profile.hasEmergencyKit ? 'Check your grab-bag and documents' : 'Pack documents, medicines and water',
          profile.hasElderlyOrChildren ? 'Plan help for older relatives or children' : 'Ask whether anyone nearby needs help',
          profile.transportMode === 'on_foot' ? 'Plan a walking route away from low streets' : 'Decide early whether to move your vehicle',
        ]
      : [
          'Charge phones and a power bank',
          'Share your plan with someone outside the area',
          'Keep a torch and radio within reach',
          'Agree a meeting point if you are separated',
        ];
  return toWireSurface([
    conditions,
    {
      id: 'guided-checklist',
      type: 'InteractiveChecklist',
      title: turn === 1 ? 'Before you decide' : 'Staying connected',
      items: items.map((label, index) => ({ id: `item-${index + 1}`, label, detail: '' })),
      allowSubmit: true,
    },
  ]);
}

export function createGuidedFallback(request: GuidedRequest) {
  const { action, profile, locationContext } = request;
  if (action === 'report') {
    const report: RehearsalReport = {
      readinessSummary: 'This is a general checklist, not an AI assessment of your decisions. Review your household plan and check official information before an emergency.',
      strengths: [],
      gaps: [],
      householdChecklist: [
        'Agree on a household communication and meeting plan.',
        profile.hasEmergencyKit ? 'Check and refresh your emergency kit and essential documents.' : 'Prepare an emergency kit and copies of essential documents.',
        profile.hasElderlyOrChildren ? 'Plan assistance and supplies for older people and children in your household.' : 'Consider any household members who may need help or medication.',
        'Check official warnings and verify shelter locations and transport arrangements.',
        'Avoid entering floodwater and follow instructions from local authorities.',
      ],
    };
    return report;
  }

  const turn = action === 'start' ? 1 : Math.min(3, request.history.filter((item) => item.role === 'agent').length + 1);
  const road = locationContext.majorRoads?.[0];
  const sceneDirective: SceneDirective = {
    setFloodDepth: [0.6, 1.0, 1.4][turn - 1],
    rainIntensity: [0.5, 0.7, 0.9][turn - 1],
    ...(turn > 1 && road ? { blockRoadName: road } : {}),
  };
  return {
    alertLevel: turn === 3 ? 'Danger' : 'Warning',
    sirenTitle: 'Hypothetical flood rehearsal',
    critique: '',
    consequence: turn > 1 ? 'The simulated water level rises and a road may be marked as blocked.' : '',
    narrative: turn === 1
      ? `Imagine heavy rain affecting ${locationContext.name}. How would your household prepare if a warning were issued?`
      : turn === 2
      ? 'Imagine conditions worsening and a familiar road becoming unavailable. What would you do next?'
      : 'Imagine communications or transport becoming disrupted. How would your household stay informed and support one another?',
    choices: [
      { id: 'check', label: 'Check official updates together', detail: 'Agree how the household will stay informed.' },
      { id: 'prepare', label: 'Review your household plan', detail: 'Consider supplies, transport and anyone needing assistance.' },
      { id: 'contact', label: 'Contact your household members', detail: 'Discuss a meeting point and alternative arrangements.' },
    ],
    sceneDirective,
    ui: guidedSurface(turn, profile),
  };
}
