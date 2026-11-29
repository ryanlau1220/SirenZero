import { coordinateKey } from './junctions';
import { distance2D } from './projection';
import type {
  DisasterState,
  GeoEnvironment,
  Point2D,
  ReliefCentre,
  RoadFeature,
  RouteEvaluation,
  RouteStatus,
} from './types';

/**
 * Home, or a shelter building's outline, farther than this from every mapped road has no known
 * road access.
 */
export const MAX_ROAD_ACCESS_M = 60;

const BLOCKED_PENALTY = 3200;
const FLOODED_PENALTY = 1800;

interface Segment {
  from: string;
  to: string;
  a: Point2D;
  b: Point2D;
  roadName: string;
  isFlooded: boolean;
  isBlocked: boolean;
}

interface Edge {
  to: string;
  length: number;
  roadName: string;
  isFlooded: boolean;
  isBlocked: boolean;
}

/**
 * Checks if a road segment is considered flooded under the current disaster state.
 * Roads submerged by >= 0.25m are treated as dangerous for cars and pedestrians.
 */
export function isRoadFlooded(road: RoadFeature, floodDepth: number): boolean {
  return floodDepth >= road.elevation + 0.25;
}

/**
 * Road segments with junction keys. Roads connect only where they share a key: an OSM node ID
 * for live data, or an exactly equal coordinate otherwise. Nothing is snapped or bridged.
 */
function buildSegments(env: GeoEnvironment, disaster: DisasterState): Segment[] {
  const blockedSet = new Set(disaster.blockedRoadIds);
  const segments: Segment[] = [];
  for (const road of env.roads) {
    const isFlooded = isRoadFlooded(road, disaster.floodDepth);
    const isBlocked = blockedSet.has(road.id);
    const keyAt = (i: number) => road.nodeKeys?.[i] ?? coordinateKey(road.points[i]);
    for (let i = 0; i < road.points.length - 1; i++) {
      const from = keyAt(i);
      const to = keyAt(i + 1);
      if (from === to) continue;
      segments.push({ from, to, a: road.points[i], b: road.points[i + 1], roadName: road.name, isFlooded, isBlocked });
    }
  }
  return segments;
}

function projectOntoSegment(p: Point2D, a: Point2D, b: Point2D): { t: number; point: Point2D; distance: number } {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq > 1e-9 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / lenSq)) : 0;
  const point = { x: a.x + t * abx, z: a.z + t * abz };
  return { t, point, distance: distance2D(p, point) };
}

/**
 * Attaches `target` to the nearest road segment that any of `outline` (the target itself, or a
 * building footprint) comes within MAX_ROAD_ACCESS_M of. The segment is split where `target`
 * projects onto it, so the route meets the road at that point.
 */
function attachToRoad(
  segments: Segment[],
  target: Point2D,
  outline: Point2D[],
  key: string
): { key: string; roadPoint: Point2D; accessMeters: number } | null {
  let bestIdx = -1;
  let bestGap = Infinity;
  for (let idx = 0; idx < segments.length; idx++) {
    let gap = Infinity;
    for (const p of outline) gap = Math.min(gap, projectOntoSegment(p, segments[idx].a, segments[idx].b).distance);
    if (gap <= MAX_ROAD_ACCESS_M && gap < bestGap) {
      bestGap = gap;
      bestIdx = idx;
    }
  }
  if (bestIdx < 0) return null;
  const seg = segments[bestIdx];
  const hit = projectOntoSegment(target, seg.a, seg.b);
  if (hit.t <= 1e-6) return { key: seg.from, roadPoint: seg.a, accessMeters: hit.distance };
  if (hit.t >= 1 - 1e-6) return { key: seg.to, roadPoint: seg.b, accessMeters: hit.distance };
  segments.splice(
    bestIdx,
    1,
    { ...seg, to: key, b: hit.point },
    { ...seg, from: key, a: hit.point }
  );
  return { key, roadPoint: hit.point, accessMeters: hit.distance };
}

function buildAdjacency(segments: Segment[]): { adjacency: Map<string, Edge[]>; points: Map<string, Point2D> } {
  const adjacency = new Map<string, Edge[]>();
  const points = new Map<string, Point2D>();
  const add = (from: string, edge: Edge) => {
    const list = adjacency.get(from);
    if (list) list.push(edge);
    else adjacency.set(from, [edge]);
  };
  for (const s of segments) {
    const length = Math.max(0.1, distance2D(s.a, s.b));
    const info = { length, roadName: s.roadName, isFlooded: s.isFlooded, isBlocked: s.isBlocked };
    add(s.from, { to: s.to, ...info });
    add(s.to, { to: s.from, ...info });
    points.set(s.from, s.a);
    points.set(s.to, s.b);
  }
  return { adjacency, points };
}

/** Minimal binary heap keyed by cost, for Dijkstra. */
class MinHeap {
  private items: Array<{ key: string; cost: number }> = [];
  get size() {
    return this.items.length;
  }
  push(key: string, cost: number) {
    const items = this.items;
    items.push({ key, cost });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].cost <= items[i].cost) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop(): { key: string; cost: number } | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0 && last) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && items[l].cost < items[m].cost) m = l;
        if (r < items.length && items[r].cost < items[m].cost) m = r;
        if (m === i) break;
        [items[m], items[i]] = [items[i], items[m]];
        i = m;
      }
    }
    return top;
  }
}

function noRoute(shelter: ReliefCentre, status: RouteStatus, warningReason: string): RouteEvaluation {
  return {
    shelterId: shelter.id,
    shelterName: shelter.name,
    status,
    reachable: false,
    compromised: true,
    path: [],
    distanceMeters: null,
    estimatedMinutesWalk: null,
    estimatedMinutesDrive: null,
    floodedSegments: 0,
    blockedSegments: 0,
    warningReason,
  };
}

/**
 * Finds the shortest road path from `env.homePoint` to `shelter` using Dijkstra on mapped roads only.
 * Flooded and blocked segments are heavily penalised so a clear detour is preferred; if only a
 * hazardous path exists it is returned as `disrupted`. When the roads do not connect, or home or the
 * shelter is not near a mapped road, no path is returned.
 */
export function evaluateEvacuationRoute(
  env: GeoEnvironment,
  shelter: ReliefCentre,
  disaster: DisasterState
): RouteEvaluation {
  const segments = buildSegments(env, disaster);
  if (segments.length === 0) {
    return noRoute(shelter, 'no_road_access', 'No mapped roads in this area');
  }
  const start = attachToRoad(segments, env.homePoint, [env.homePoint], '__home__');
  if (!start) {
    return noRoute(shelter, 'no_road_access', `Starting point is more than ${MAX_ROAD_ACCESS_M}m from a mapped road`);
  }
  const footprint = env.buildings.find((b) => b.id === shelter.buildingId)?.footprint ?? [];
  const end = attachToRoad(segments, shelter.position, [shelter.position, ...footprint], '__shelter__');
  if (!end) {
    return noRoute(shelter, 'no_road_access', `Shelter building is more than ${MAX_ROAD_ACCESS_M}m from a mapped road`);
  }

  const { adjacency, points } = buildAdjacency(segments);
  const dist = new Map<string, number>([[start.key, 0]]);
  const prev = new Map<string, { key: string; edge: Edge }>();
  const heap = new MinHeap();
  heap.push(start.key, 0);
  const settled = new Set<string>();

  while (heap.size > 0) {
    const current = heap.pop()!;
    if (settled.has(current.key)) continue;
    settled.add(current.key);
    if (current.key === end.key) break;
    for (const edge of adjacency.get(current.key) ?? []) {
      if (settled.has(edge.to)) continue;
      const penalty = (edge.isBlocked ? BLOCKED_PENALTY : 0) + (edge.isFlooded ? FLOODED_PENALTY : 0);
      const nextCost = current.cost + edge.length + penalty;
      if (nextCost < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nextCost);
        prev.set(edge.to, { key: current.key, edge });
        heap.push(edge.to, nextCost);
      }
    }
  }

  if (start.key !== end.key && !prev.has(end.key)) {
    return noRoute(shelter, 'no_connected_route', 'Mapped roads do not connect the starting point to this shelter');
  }

  const roadPath: Point2D[] = [];
  let totalMeters = start.accessMeters + end.accessMeters;
  let floodedSegments = 0;
  let blockedSegments = 0;
  const hazardRoads = new Set<string>();
  let walkKey = end.key;
  roadPath.push(points.get(walkKey) ?? end.roadPoint);
  while (walkKey !== start.key) {
    const step = prev.get(walkKey);
    if (!step) break;
    totalMeters += step.edge.length;
    const label = step.edge.roadName || 'an unnamed road';
    if (step.edge.isFlooded) {
      floodedSegments++;
      hazardRoads.add(label);
    }
    if (step.edge.isBlocked) {
      blockedSegments++;
      hazardRoads.add(label);
    }
    walkKey = step.key;
    roadPath.push(points.get(walkKey) ?? start.roadPoint);
  }
  roadPath.reverse();
  const path = [env.homePoint, ...roadPath, shelter.position].filter(
    (p, i, all) => i === 0 || distance2D(p, all[i - 1]) > 1e-6
  );

  const congestionMultiplier = 1 + Math.max(0, disaster.trafficDensity - 0.5) * 1.4 + (blockedSegments > 0 ? 0.9 : 0);
  const disrupted = floodedSegments > 0 || blockedSegments > 0;
  const roundedMeters = Math.round(totalMeters);
  const hazardList = Array.from(hazardRoads).slice(0, 2).join(', ');

  let warningReason: string | undefined;
  if (blockedSegments > 0 && floodedSegments > 0) {
    warningReason = `Route crosses flooded and blocked roads (${hazardList})`;
  } else if (blockedSegments > 0) {
    warningReason = `Road blockage along ${hazardList}`;
  } else if (floodedSegments > 0) {
    warningReason = `Standing water above 0.25m on ${hazardList}`;
  }

  return {
    shelterId: shelter.id,
    shelterName: shelter.name,
    status: disrupted ? 'disrupted' : 'clear',
    reachable: !disrupted,
    compromised: disrupted,
    path,
    distanceMeters: roundedMeters,
    estimatedMinutesWalk: Math.max(2, Math.round(roundedMeters / 72)),
    estimatedMinutesDrive: Math.max(1, Math.round((roundedMeters / 250) * congestionMultiplier)),
    floodedSegments,
    blockedSegments,
    warningReason,
  };
}

const STATUS_RANK: Record<RouteStatus, number> = {
  clear: 0,
  disrupted: 1,
  no_connected_route: 2,
  no_road_access: 3,
};

/**
 * Evaluates routes to all shelters: clear routes first, then disrupted, then shelters with no
 * road path; shorter distances first within each group.
 */
export function evaluateAllReliefRoutes(env: GeoEnvironment, disaster: DisasterState): RouteEvaluation[] {
  return env.reliefCentres
    .map((shelter) => evaluateEvacuationRoute(env, shelter, disaster))
    .sort((a, b) => {
      if (a.status !== b.status) return STATUS_RANK[a.status] - STATUS_RANK[b.status];
      return (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity);
    });
}
