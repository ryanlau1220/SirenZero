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
  groundElevation: number; // meters relative to local datum (0 = river bank low point)
  capacity?: number; // for relief centres
  shelterType?: string;
}

export type RoadClass = 'primary' | 'secondary' | 'residential' | 'footway';

export interface RoadFeature {
  id: string;
  name: string;
  roadClass: RoadClass;
  width: number; // meters
  points: Point2D[];
  elevation: number; // average elevation above datum in meters
}

export interface WaterwayFeature {
  id: string;
  name: string;
  width: number; // meters
  points: Point2D[];
  isPolygon?: boolean;
}

export interface ReliefCentre {
  id: string;
  buildingId: string;
  name: string;
  shelterType: string;
  capacity: number;
  position: Point2D;
  elevation: number; // meters above datum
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

export interface RouteEvaluation {
  shelterId: string;
  shelterName: string;
  reachable: boolean;
  compromised: boolean;
  path: Point2D[];
  distanceMeters: number;
  estimatedMinutesWalk: number;
  estimatedMinutesDrive: number;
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
