import { distance2D } from './projection';
import type {
  DisasterState,
  GeoEnvironment,
  Point2D,
  ReliefCentre,
  RoadFeature,
  RouteEvaluation,
} from './types';

interface GraphNode {
  key: string;
  point: Point2D;
  edges: Array<{
    to: string;
    length: number;
    roadId: string;
    roadName: string;
    elevation: number;
    isFlooded: boolean;
    isBlocked: boolean;
  }>;
}

const SNAP_GRID_M = 8;

function quantizeKey(p: Point2D): string {
  const qx = Math.round(p.x / SNAP_GRID_M);
  const qz = Math.round(p.z / SNAP_GRID_M);
  return `${qx},${qz}`;
}

/**
 * Checks if a road segment is considered flooded under the current disaster state.
 * Roads submerged by >= 0.30m are dangerous for sedans and pedestrians.
 */
export function isRoadFlooded(road: RoadFeature, floodDepth: number): boolean {
  return floodDepth >= road.elevation + 0.25;
}

/**
 * Builds a snapped undirected road graph from environment roads and marks
 * flooded / blocked segments against the active DisasterState.
 */
function buildRoadGraph(env: GeoEnvironment, disaster: DisasterState): Map<string, GraphNode> {
  const nodes = new Map<string, GraphNode>();
  const blockedSet = new Set(disaster.blockedRoadIds);

  const ensureNode = (p: Point2D): GraphNode => {
    const key = quantizeKey(p);
    let existing = nodes.get(key);
    if (!existing) {
      existing = { key, point: { x: p.x, z: p.z }, edges: [] };
      nodes.set(key, existing);
    }
    return existing;
  };

  for (const road of env.roads) {
    const flooded = isRoadFlooded(road, disaster.floodDepth);
    const blocked = blockedSet.has(road.id);

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = ensureNode(road.points[i]);
      const b = ensureNode(road.points[i + 1]);
      if (a.key === b.key) continue;
      const length = Math.max(1, distance2D(a.point, b.point));

      a.edges.push({
        to: b.key,
        length,
        roadId: road.id,
        roadName: road.name,
        elevation: road.elevation,
        isFlooded: flooded,
        isBlocked: blocked,
      });
      b.edges.push({
        to: a.key,
        length,
        roadId: road.id,
        roadName: road.name,
        elevation: road.elevation,
        isFlooded: flooded,
        isBlocked: blocked,
      });
    }
  }

  // Connect nearby disconnected road endpoints within 35m (bridging small OSM junction gaps)
  const nodeList = Array.from(nodes.values());
  for (let i = 0; i < nodeList.length; i++) {
    for (let j = i + 1; j < nodeList.length; j++) {
      const a = nodeList[i];
      const b = nodeList[j];
      const d = distance2D(a.point, b.point);
      if (d <= 30 && !a.edges.some((e) => e.to === b.key)) {
        a.edges.push({
          to: b.key,
          length: d,
          roadId: 'connector',
          roadName: 'Connector',
          elevation: 1.5,
          isFlooded: false,
          isBlocked: false,
        });
        b.edges.push({
          to: a.key,
          length: d,
          roadId: 'connector',
          roadName: 'Connector',
          elevation: 1.5,
          isFlooded: false,
          isBlocked: false,
        });
      }
    }
  }

  return nodes;
}

function findNearestNode(nodes: Map<string, GraphNode>, target: Point2D): GraphNode | null {
  let best: GraphNode | null = null;
  let bestDist = Infinity;
  for (const node of nodes.values()) {
    const d = distance2D(node.point, target);
    if (d < bestDist) {
      bestDist = d;
      best = node;
    }
  }
  return best;
}

/**
 * Solves the optimal evacuation path from `env.homePoint` to `shelter` using Dijkstra.
 * Strongly penalizes flooded and blocked segments so safe detours are chosen first;
 * if no dry/unblocked route exists, returns the compromised route with explicit hazard counts.
 */
export function evaluateEvacuationRoute(
  env: GeoEnvironment,
  shelter: ReliefCentre,
  disaster: DisasterState
): RouteEvaluation {
  const graph = buildRoadGraph(env, disaster);
  const startNode = findNearestNode(graph, env.homePoint);
  const endNode = findNearestNode(graph, shelter.position);

  if (!startNode || !endNode) {
    const directDist = Math.round(distance2D(env.homePoint, shelter.position));
    return {
      shelterId: shelter.id,
      shelterName: shelter.name,
      reachable: true,
      compromised: disaster.floodDepth > 1.2,
      path: [env.homePoint, shelter.position],
      distanceMeters: directDist,
      estimatedMinutesWalk: Math.max(2, Math.round(directDist / 70)),
      estimatedMinutesDrive: Math.max(1, Math.round(directDist / 260)),
      floodedSegments: disaster.floodDepth > 1.2 ? 1 : 0,
      blockedSegments: 0,
      warningReason: disaster.floodDepth > 1.2 ? 'Direct corridor exposed to high water' : undefined,
    };
  }

  const dist = new Map<string, number>();
  const prev = new Map<
    string,
    { key: string; isFlooded: boolean; isBlocked: boolean; roadName: string; length: number }
  >();
  const visited = new Set<string>();

  dist.set(startNode.key, 0);

  while (visited.size < graph.size) {
    let currKey: string | null = null;
    let currCost = Infinity;
    for (const [k, v] of dist.entries()) {
      if (!visited.has(k) && v < currCost) {
        currCost = v;
        currKey = k;
      }
    }
    if (!currKey || currKey === endNode.key) break;
    visited.add(currKey);

    const currNode = graph.get(currKey);
    if (!currNode) continue;

    for (const edge of currNode.edges) {
      if (visited.has(edge.to)) continue;
      // Heavy hazard penalty makes Dijkstra route around flooded/blocked roads whenever a safe detour exists
      const penalty = (edge.isBlocked ? 3200 : 0) + (edge.isFlooded ? 1800 : 0);
      const nextCost = currCost + edge.length + penalty;
      if (nextCost < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, nextCost);
        prev.set(edge.to, {
          key: currKey,
          isFlooded: edge.isFlooded,
          isBlocked: edge.isBlocked,
          roadName: edge.roadName,
          length: edge.length,
        });
      }
    }
  }

  if (!prev.has(endNode.key) && startNode.key !== endNode.key) {
    const directDist = Math.round(distance2D(env.homePoint, shelter.position));
    return {
      shelterId: shelter.id,
      shelterName: shelter.name,
      reachable: false,
      compromised: true,
      path: [env.homePoint, shelter.position],
      distanceMeters: directDist,
      estimatedMinutesWalk: Math.max(3, Math.round(directDist / 65)),
      estimatedMinutesDrive: Math.max(2, Math.round(directDist / 220)),
      floodedSegments: 1,
      blockedSegments: disaster.blockedRoadIds.length > 0 ? 1 : 0,
      warningReason: 'No connected dry road path available',
    };
  }

  const pathPoints: Point2D[] = [shelter.position];
  let totalMeters = distance2D(endNode.point, shelter.position);
  let floodedSegments = 0;
  let blockedSegments = 0;
  const hazardRoads = new Set<string>();

  let walkKey = endNode.key;
  while (walkKey !== startNode.key) {
    const node = graph.get(walkKey);
    if (node) pathPoints.push(node.point);
    const step = prev.get(walkKey);
    if (!step) break;
    totalMeters += step.length;
    if (step.isFlooded) {
      floodedSegments++;
      hazardRoads.add(step.roadName);
    }
    if (step.isBlocked) {
      blockedSegments++;
      hazardRoads.add(step.roadName);
    }
    walkKey = step.key;
  }

  pathPoints.push(startNode.point);
  pathPoints.push(env.homePoint);
  pathPoints.reverse();
  totalMeters += distance2D(env.homePoint, startNode.point);

  const congestionMultiplier = 1 + Math.max(0, disaster.trafficDensity - 0.5) * 1.4 + (blockedSegments > 0 ? 0.9 : 0);
  const compromised = floodedSegments > 0 || blockedSegments > 0;
  const roundedMeters = Math.round(totalMeters);

  let warningReason: string | undefined;
  if (blockedSegments > 0 && floodedSegments > 0) {
    warningReason = `Route crosses flooded and blocked corridors (${Array.from(hazardRoads).slice(0, 2).join(', ')})`;
  } else if (blockedSegments > 0) {
    warningReason = `Road blockage along ${Array.from(hazardRoads).slice(0, 2).join(', ')}`;
  } else if (floodedSegments > 0) {
    warningReason = `Standing water above 0.25m on ${Array.from(hazardRoads).slice(0, 2).join(', ')}`;
  }

  return {
    shelterId: shelter.id,
    shelterName: shelter.name,
    reachable: !compromised,
    compromised,
    path: pathPoints,
    distanceMeters: roundedMeters,
    estimatedMinutesWalk: Math.max(2, Math.round(roundedMeters / 72)),
    estimatedMinutesDrive: Math.max(1, Math.round((roundedMeters / 250) * congestionMultiplier)),
    floodedSegments,
    blockedSegments,
    warningReason,
  };
}

/**
 * Evaluates routes to all relief centres and sorts safest & closest first.
 */
export function evaluateAllReliefRoutes(
  env: GeoEnvironment,
  disaster: DisasterState
): RouteEvaluation[] {
  return env.reliefCentres
    .map((shelter) => evaluateEvacuationRoute(env, shelter, disaster))
    .sort((a, b) => {
      if (a.compromised !== b.compromised) return a.compromised ? 1 : -1;
      return a.distanceMeters - b.distanceMeters;
    });
}
