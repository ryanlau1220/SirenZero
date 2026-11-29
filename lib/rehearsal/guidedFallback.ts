import type { HouseholdProfile, RehearsalReport, RehearsalTurn, SceneDirective } from '../geospatial/types';

export interface GuidedRequest {
  action: 'start' | 'respond' | 'report';
  locationContext: { name: string; majorRoads: string[] };
  profile: HouseholdProfile;
  history: RehearsalTurn[];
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
  };
}
