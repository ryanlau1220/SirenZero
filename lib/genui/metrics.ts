import type { MetricKey } from './catalog';
import type { RouteEvaluation, RouteStatus } from '../geospatial/types';

/** Deterministic simulation state that SimulationMetrics and route facts bind to. */
export interface SimulationSnapshot {
  floodDepth: number;
  rainIntensity: number;
  trafficDensity: number;
  blockedRoads: number;
  exposedBuildings: number;
  floodedRoads: number;
  routes: readonly RouteEvaluation[];
  highlightedShelterId: string | null;
}

export interface MetricReading {
  key: MetricKey;
  label: string;
  value: string;
  note?: string;
  /** Icon cue for readings that have one. The value text always states the status too. */
  status?: 'clear' | 'caution';
}

const LABELS: Record<MetricKey, string> = {
  flood_depth: 'Simulated water',
  rain_intensity: 'Rain',
  exposed_buildings: 'Buildings exposed',
  flooded_roads: 'Flooded roads',
  blocked_roads: 'Road disruptions',
  traffic_level: 'Traffic',
  route_status: 'Route status',
  route_distance: 'Route distance',
  route_walk_time: 'Walking estimate',
  route_drive_time: 'Driving estimate',
};

export function shelterDisplayName(name: string): string {
  return name.replace(/\s*\(PPS\)/gi, '');
}

/** The route a reading describes: the named shelter's route, else the highlighted one. */
export function routeFor(snapshot: SimulationSnapshot, shelterId: string | null): RouteEvaluation | null {
  const targetId = shelterId ?? snapshot.highlightedShelterId;
  return (
    snapshot.routes.find((route) => route.shelterId === targetId) ??
    (shelterId ? null : snapshot.routes[0] ?? null)
  );
}

/** Plain-language route status; only `clear` means no simulated disruption was found. */
export const ROUTE_STATUS_TEXT: Record<RouteStatus, string> = {
  clear: 'No simulated disruption',
  disrupted: 'Disrupted',
  no_connected_route: 'No connected road route',
  no_road_access: 'No road access',
};

function band(value: number, bands: ReadonlyArray<[number, string]>, top: string): string {
  return bands.find(([limit]) => value < limit)?.[1] ?? top;
}

export function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

export function readMetric(key: MetricKey, snapshot: SimulationSnapshot, shelterId: string | null): MetricReading {
  const label = LABELS[key];
  switch (key) {
    case 'flood_depth':
      return { key, label, value: `${snapshot.floodDepth.toFixed(2)} m` };
    case 'rain_intensity':
      return {
        key,
        label,
        value: band(snapshot.rainIntensity, [[0.05, 'None'], [0.35, 'Light'], [0.7, 'Moderate']], 'Heavy'),
        note: `${Math.round(snapshot.rainIntensity * 100)}% intensity`,
      };
    case 'exposed_buildings':
      return { key, label, value: String(snapshot.exposedBuildings), note: 'ground floors below the water' };
    case 'flooded_roads':
      return { key, label, value: String(snapshot.floodedRoads) };
    case 'blocked_roads':
      return { key, label, value: String(snapshot.blockedRoads) };
    case 'traffic_level':
      return {
        key,
        label,
        value: band(snapshot.trafficDensity, [[0.8, 'Light'], [1.15, 'Moderate'], [1.4, 'Heavy']], 'Severe'),
      };
    default: {
      const route = routeFor(snapshot, shelterId);
      if (!route) return { key, label, value: 'No mapped route' };
      if (key === 'route_status') {
        return route.status === 'clear'
          ? { key, label, value: ROUTE_STATUS_TEXT.clear, note: 'Real conditions unknown', status: 'clear' }
          : { key, label, value: ROUTE_STATUS_TEXT[route.status], note: route.warningReason, status: 'caution' };
      }
      const minutes = key === 'route_walk_time' ? route.estimatedMinutesWalk : route.estimatedMinutesDrive;
      const value = key === 'route_distance' ? route.distanceMeters : minutes;
      if (value === null) return { key, label, value: 'No road route', note: route.warningReason };
      return { key, label, value: key === 'route_distance' ? formatDistance(value) : `${value} min` };
    }
  }
}
