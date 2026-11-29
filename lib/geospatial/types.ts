import type { GenUIComponentType, GenUISurface } from '../genui/catalog';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Point2D {
  x: number;
  z: number;
}

export type BuildingKind =
  | 'residential'
  | 'commercial'
  | 'civic'
  | 'relief_centre';

export interface BuildingFeature {
  id: string;
  name?: string;
  kind: BuildingKind;
  footprint: Point2D[];
  centroid: Point2D;
  height: number; // meters
  /** Estimated, not measured: see GeoEnvironment.terrain. Meters above the local river-bank datum. */
  groundElevation: number;
  shelterType?: string;
}

export type RoadClass = 'primary' | 'secondary' | 'residential' | 'footway';

export interface RoadFeature {
  id: string;
  name: string;
  roadClass: RoadClass;
  width: number; // meters
  points: Point2D[];
  /**
   * Junction identity for each point, aligned with `points`. Two roads connect only where they
   * share a key (OSM node IDs for live data). Without keys, only exactly equal coordinates connect.
   */
  nodeKeys?: string[];
  /** Estimated, not measured: see GeoEnvironment.terrain. */
  elevation: number;
}

export interface WaterwayFeature {
  id: string;
  name: string;
  width: number; // meters
  points: Point2D[];
  isPolygon?: boolean;
}

/**
 * A simulated shelter placeholder. For live data this is a public building tagged in OSM
 * (school, community centre, town hall, place of worship); it is never a verified PPS.
 */
export interface ReliefCentre {
  id: string;
  buildingId: string;
  name: string;
  shelterType: string;
  position: Point2D;
  /** Same estimate as the building's groundElevation. */
  elevation: number;
}
/**
 * How elevations were produced. No measured terrain data is used; this records the estimate.
 * - waterway-distance: rises with distance from the nearest mapped waterway.
 * - flat-default: no waterways mapped, so every feature gets the same default elevation.
 */
export interface TerrainInfo {
  source: 'estimated';
  method: 'waterway-distance' | 'flat-default';
}

export interface GeoEnvironment {
  id: string;
  name: string;
  region: string;
  country: string;
  center: LatLon;
  radiusMeters: number;
  source: 'osm-live' | 'curated-osm';
  summary: string;
  homePoint: Point2D;
  homeLabel: string;
  buildings: BuildingFeature[];
  roads: RoadFeature[];
  waterways: WaterwayFeature[];
  reliefCentres: ReliefCentre[];
  terrain: TerrainInfo;
  terrainBounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
  };
}

export type DisasterScenarioType =
  | 'calm'
  | 'flash_flood'
  | 'road_blockage'
  | 'monsoon_surge';

export interface RoadBlockage {
  id: string;
  roadId: string;
  roadName: string;
  position: Point2D;
  reason: string;
}

export interface DisasterState {
  scenario: DisasterScenarioType;
  floodDepth: number; // meters above river bank datum (0.0 to 2.5)
  rainIntensity: number; // 0 to 1
  trafficDensity: number; // 0.3 to 1.5
  blockedRoadIds: string[];
  blockages: RoadBlockage[];
  highlightedShelterId: string | null;
}

/**
 * - clear: a connected road path exists with no simulated flooding or blockage.
 * - disrupted: the only connected path crosses flooded or blocked roads.
 * - no_connected_route: home and shelter are near mapped roads, but the roads do not connect.
 * - no_road_access: home or shelter is too far from any mapped road, or there are no roads.
 */
export type RouteStatus = 'clear' | 'disrupted' | 'no_connected_route' | 'no_road_access';
export interface RouteEvaluation {
  shelterId: string;
  shelterName: string;
  status: RouteStatus;
  /** True only for `clear`. */
  reachable: boolean;
  /** True for every status except `clear`. */
  compromised: boolean;
  /** Empty when no road path exists; a straight line is never substituted. */
  path: Point2D[];
  /** Null when no road path exists. */
  distanceMeters: number | null;
  estimatedMinutesWalk: number | null;
  estimatedMinutesDrive: number | null;
  floodedSegments: number;
  blockedSegments: number;
  warningReason?: string;
}

export interface HouseholdProfile {
  householdSize: number;
  hasElderlyOrChildren: boolean;
  transportMode: 'car' | 'motorcycle' | 'on_foot';
  hasEmergencyKit: boolean;
}

export type AlertLevel = 'Advisory' | 'Warning' | 'Danger';

export interface RehearsalChoice {
  id: string;
  label: string;
  detail: string;
}

export interface SceneDirective {
  floodDepthDelta?: number;
  setFloodDepth?: number;
  blockRoadName?: string;
  highlightShelterId?: string;
  rainIntensity?: number;
}

export interface PreparednessGap {
  category: 'Timing' | 'Route Awareness' | 'Household Readiness' | 'Shelter Knowledge';
  severity: 'High' | 'Medium' | 'Low';
  finding: string;
  actionItem: string;
}

/** How a decision was made: a listed choice, typed text, or a generative UI component. */
export type DecisionSource = 'choice' | 'custom' | GenUIComponentType;

export interface RehearsalTurn {
  id: string;
  stepNumber: number;
  role: 'agent' | 'user';
  alertLevel?: AlertLevel;
  sirenTitle?: string;
  narrative: string;
  critique?: string;
  consequence?: string;
  choices?: RehearsalChoice[];
  selectedChoiceLabel?: string;
  decisionSource?: DecisionSource;
  sceneDirective?: SceneDirective;
  /** Validated generative UI composed for this turn. */
  ui?: GenUISurface;
}

export interface RehearsalReport {
  readinessSummary: string;
  strengths: string[];
  gaps: PreparednessGap[];
  householdChecklist: string[];
  ui?: GenUISurface;
}

export interface CameraPreset {
  id: 'overview' | 'street' | 'shelters' | 'floodzone';
  label: string;
}
