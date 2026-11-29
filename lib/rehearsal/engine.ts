import type {
  DisasterScenarioType,
  DisasterState,
  GeoEnvironment,
  PreparednessGap,
  ReliefCentre,
  RoadBlockage,
  RoadFeature,
  SceneDirective,
} from '../geospatial/types';

/** Case-, width- and whitespace-insensitive form of a road name, for exact comparison. */
export function normalizeRoadName(name: string): string {
  return name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * All road segments whose name exactly matches `name` after normalisation. OSM splits one street
 * into many segments, so a named street is returned as a whole. Unnamed roads never match.
 */
export function findRoadsByName(env: GeoEnvironment, name: string): RoadFeature[] {
  const needle = normalizeRoadName(name);
  if (!needle) return [];
  return env.roads.filter((r) => r.name && normalizeRoadName(r.name) === needle);
}

/** The shelter with exactly this id, or undefined. Names are not matched. */
export function findShelterById(env: GeoEnvironment, id: string | undefined): ReliefCentre | undefined {
  const needle = id?.trim();
  return needle ? env.reliefCentres.find((s) => s.id === needle) : undefined;
}

/**
 * Marks every segment of `roads` blocked and adds one blockage marker at the middle segment.
 * Returns the inputs unchanged when `roads` is empty or already fully blocked.
 */
export function addRoadBlockage(
  blockedRoadIds: string[],
  blockages: RoadBlockage[],
  roads: RoadFeature[],
  reason: string,
  idPrefix: string
): { blockedRoadIds: string[]; blockages: RoadBlockage[] } {
  const newIds = roads.map((r) => r.id).filter((id) => !blockedRoadIds.includes(id));
  const marker = roads[Math.floor(roads.length / 2)];
  if (newIds.length === 0 || !marker || marker.points.length === 0) return { blockedRoadIds, blockages };
  const mid = marker.points[Math.floor(marker.points.length / 2)];
  return {
    blockedRoadIds: [...blockedRoadIds, ...newIds],
    blockages: [
      ...blockages,
      { id: `${idPrefix}-${marker.id}`, roadId: marker.id, roadName: marker.name, position: { x: mid.x, z: mid.z }, reason },
    ],
  };
}

/** A road plus every other segment of the same named street. */
function wholeStreet(env: GeoEnvironment, road: RoadFeature | undefined): RoadFeature[] {
  if (!road) return [];
  return road.name ? findRoadsByName(env, road.name) : [road];
}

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
  const targetStreet = wholeStreet(env, targetRoad);
  // A different street from the first, not just another segment of it.
  const secondaryRoad = [...arterialRoads, ...env.roads].find((r) => !targetStreet.includes(r));
  const secondaryStreet = wholeStreet(env, secondaryRoad);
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
    const first = addRoadBlockage([], [], targetStreet, 'Fallen tree & stalled vehicles', 'blk-1');
    const both = addRoadBlockage(first.blockedRoadIds, first.blockages, secondaryStreet, 'Police traffic diversion', 'blk-2');
    return {
      scenario,
      floodDepth: 0.35,
      rainIntensity: 0.4,
      trafficDensity: 1.35,
      blockedRoadIds: both.blockedRoadIds,
      blockages: both.blockages,
      highlightedShelterId: env.reliefCentres[0]?.id ?? null,
    };
  }

  // monsoon_surge: combined high flood + blockage
  const surge = addRoadBlockage([], [], targetStreet, 'Submerged underpass & debris', 'blk-1');
  return {
    scenario: 'monsoon_surge',
    floodDepth: 1.75,
    rainIntensity: 1.0,
    trafficDensity: 1.45,
    blockedRoadIds: surge.blockedRoadIds,
    blockages: surge.blockages,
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
  // Only an exact road name blocks anything. An unknown name is ignored rather than redirected.
  if (directive.blockRoadName) {
    ({ blockedRoadIds, blockages } = addRoadBlockage(
      blockedRoadIds,
      blockages,
      findRoadsByName(env, directive.blockRoadName),
      'Scenario disruption reported during rehearsal',
      'blk-ai'
    ));
  }
  const highlightedShelterId = findShelterById(env, directive.highlightShelterId)?.id ?? current.highlightedShelterId;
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
