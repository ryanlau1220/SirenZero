import type {
  DisasterScenarioType,
  DisasterState,
  GeoEnvironment,
  PreparednessGap,
  RoadBlockage,
  SceneDirective,
} from '../geospatial/types';

export function createInitialDisasterState(
  env: GeoEnvironment,
  scenario: DisasterScenarioType = 'calm'
): DisasterState {
  if (scenario === 'calm') {
    return {
      scenario: 'calm',
      floodDepth: 0,
      rainIntensity: 0,
      trafficDensity: 0.65,
      blockedRoadIds: [],
      blockages: [],
      highlightedShelterId: env.reliefCentres[0]?.id ?? null,
    };
  }

  const arterialRoads = env.roads.filter(
    (r) => r.roadClass === 'primary' || r.roadClass === 'secondary'
  );
  const targetRoad = arterialRoads[0] ?? env.roads[0];
  const secondaryRoad = arterialRoads[1] ?? env.roads[1];

  const makeBlockage = (road: typeof targetRoad, reason: string, idx: number): RoadBlockage | null => {
    if (!road || road.points.length === 0) return null;
    const mid = road.points[Math.floor(road.points.length / 2)];
    return {
      id: `blk-${idx}-${road.id}`,
      roadId: road.id,
      roadName: road.name,
      position: { x: mid.x, z: mid.z },
      reason,
    };
  };

  if (scenario === 'flash_flood') {
    return {
      scenario,
      floodDepth: 1.15,
      rainIntensity: 0.75,
      trafficDensity: 1.05,
      blockedRoadIds: [],
      blockages: [],
      highlightedShelterId: env.reliefCentres[0]?.id ?? null,
    };
  }

  if (scenario === 'road_blockage') {
    const b1 = makeBlockage(targetRoad, 'Fallen tree & stalled vehicles', 1);
    const b2 = makeBlockage(secondaryRoad, 'Police traffic diversion', 2);
    const blockages = [b1, b2].filter((b): b is RoadBlockage => b !== null);
    return {
      scenario,
      floodDepth: 0.35,
      rainIntensity: 0.4,
      trafficDensity: 1.35,
      blockedRoadIds: blockages.map((b) => b.roadId),
      blockages,
      highlightedShelterId: env.reliefCentres[0]?.id ?? null,
    };
  }

  // monsoon_surge: combined high flood + blockage
  const b1 = makeBlockage(targetRoad, 'Submerged underpass & debris', 1);
  const blockages = b1 ? [b1] : [];
  return {
    scenario: 'monsoon_surge',
    floodDepth: 1.75,
    rainIntensity: 1.0,
    trafficDensity: 1.45,
    blockedRoadIds: blockages.map((b) => b.roadId),
    blockages,
    highlightedShelterId: env.reliefCentres[0]?.id ?? null,
  };
}

/**
 * Pure reducer applying an AI rehearsal agent's SceneDirective onto the current 3D DisasterState.
 */
export function applySceneDirective(
  current: DisasterState,
  env: GeoEnvironment,
  directive: SceneDirective | undefined
): DisasterState {
  if (!directive) return current;

  let floodDepth = current.floodDepth;
  if (typeof directive.setFloodDepth === 'number' && Number.isFinite(directive.setFloodDepth)) {
    floodDepth = directive.setFloodDepth;
  } else if (
    typeof directive.floodDepthDelta === 'number' &&
    Number.isFinite(directive.floodDepthDelta)
  ) {
    floodDepth = current.floodDepth + directive.floodDepthDelta;
  }
  floodDepth = Number(Math.max(0, Math.min(2.5, floodDepth)).toFixed(2));

  let rainIntensity = current.rainIntensity;
  if (typeof directive.rainIntensity === 'number' && Number.isFinite(directive.rainIntensity)) {
    rainIntensity = Math.max(0, Math.min(1, directive.rainIntensity));
  }

  let blockedRoadIds = [...current.blockedRoadIds];
  let blockages = [...current.blockages];

  if (directive.blockRoadName && directive.blockRoadName.trim().length > 0) {
    const needle = directive.blockRoadName.trim().toLowerCase();
    const matched =
      env.roads.find((r) => r.name.toLowerCase().includes(needle)) ??
      env.roads.find(
        (r) =>
          (r.roadClass === 'primary' || r.roadClass === 'secondary') &&
          !blockedRoadIds.includes(r.id)
      );

    if (matched && !blockedRoadIds.includes(matched.id) && matched.points.length > 0) {
      const mid = matched.points[Math.floor(matched.points.length / 2)];
      blockedRoadIds.push(matched.id);
      blockages.push({
        id: `blk-ai-${matched.id}`,
        roadId: matched.id,
        roadName: matched.name,
        position: { x: mid.x, z: mid.z },
        reason: 'Scenario disruption reported during rehearsal',
      });
    }
  }

  let highlightedShelterId = current.highlightedShelterId;
  if (directive.highlightShelterId) {
    const found = env.reliefCentres.find(
      (s) =>
        s.id === directive.highlightShelterId ||
        s.name.toLowerCase().includes(directive.highlightShelterId!.toLowerCase())
    );
    if (found) {
      highlightedShelterId = found.id;
    }
  }

  const nextScenario: DisasterScenarioType =
    floodDepth >= 1.4 && blockedRoadIds.length > 0
      ? 'monsoon_surge'
      : floodDepth >= 0.7
      ? 'flash_flood'
      : blockedRoadIds.length > 0
      ? 'road_blockage'
      : current.scenario;

  return {
    ...current,
    scenario: nextScenario,
    floodDepth,
    rainIntensity,
    trafficDensity: Math.min(1.5, 0.7 + floodDepth * 0.25 + blockedRoadIds.length * 0.2),
    blockedRoadIds,
    blockages,
    highlightedShelterId,
  };
}

/**
 * Counts how many buildings have ground floors exposed to floodwater at the given depth.
 */
export function countExposedBuildings(env: GeoEnvironment, floodDepth: number): {
  exposedBuildings: number;
  floodedRoads: number;
  dryShelters: number;
} {
  let exposedBuildings = 0;
  for (const b of env.buildings) {
    if (b.kind === 'relief_centre') continue;
    if (floodDepth > b.groundElevation) {
      exposedBuildings++;
    }
  }

  let floodedRoads = 0;
  for (const r of env.roads) {
    if (floodDepth >= r.elevation + 0.25) {
      floodedRoads++;
    }
  }

  let dryShelters = 0;
  for (const s of env.reliefCentres) {
    if (floodDepth < s.elevation) {
      dryShelters++;
    }
  }

  return { exposedBuildings, floodedRoads, dryShelters };
}

export function sortPreparednessGaps(gaps: PreparednessGap[]): PreparednessGap[] {
  const rank = { High: 0, Medium: 1, Low: 2 };
  return [...gaps].sort((a, b) => rank[a.severity] - rank[b.severity]);
}
