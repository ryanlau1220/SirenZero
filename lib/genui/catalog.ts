/**
 * SirenZero generative UI catalog, modelled on A2UI (https://github.com/a2ui-project/a2ui).
 *
 * The model describes UI as data: a flat list of components, each naming exactly one
 * entry from this catalog. SirenZero renders them with its own React components, so a
 * surface can never carry HTML, scripts, URLs or styles. Simulation numbers are never
 * part of a surface either: components refer to metric keys, shelter ids, road names and
 * recorded decisions, and the app fills in the values from deterministic state.
 */

export const GENUI_CATALOG_ID = 'sirenzero.rehearsal/v1';

export const GENUI_COMPONENT_TYPES = [
  'SimulationMetrics',
  'DecisionTree',
  'FlowDiagram',
  'ComparisonCard',
  'ScenarioTimeline',
  'InteractiveChecklist',
  'DecisionCards',
] as const;
export type GenUIComponentType = (typeof GENUI_COMPONENT_TYPES)[number];

export type GenUIPhase = 'step' | 'report';

/** Components the model may compose in each phase. Decision components need live choices. */
export const PHASE_COMPONENTS: Record<GenUIPhase, readonly GenUIComponentType[]> = {
  step: GENUI_COMPONENT_TYPES,
  report: ['ScenarioTimeline', 'FlowDiagram', 'ComparisonCard', 'SimulationMetrics'],
};

/** Readings the simulation can supply. The model chooses keys; it never supplies values. */
export const METRIC_KEYS = [
  'flood_depth',
  'rain_intensity',
  'exposed_buildings',
  'flooded_roads',
  'blocked_roads',
  'traffic_level',
  'route_status',
  'route_distance',
  'route_walk_time',
  'route_drive_time',
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
export const ROUTE_METRIC_KEYS: readonly MetricKey[] = [
  'route_status',
  'route_distance',
  'route_walk_time',
  'route_drive_time',
];

export const TONES = ['neutral', 'caution', 'critical'] as const;
export type Tone = (typeof TONES)[number];

export const FLOW_STATUSES = ['done', 'now', 'next', 'blocked'] as const;
export type FlowStatus = (typeof FLOW_STATUSES)[number];

export const ASSESSMENTS = ['strength', 'tradeoff', 'concern'] as const;
export type Assessment = (typeof ASSESSMENTS)[number];

export const TIMELINE_KINDS = ['alert', 'decision', 'escalation', 'next'] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

export const DECISION_FACTORS = [
  'time_critical',
  'water_exposure',
  'route_dependent',
  'mobility_support',
  'power_comms',
  'supplies',
  'stay_informed',
] as const;
export type DecisionFactor = (typeof DECISION_FACTORS)[number];

/** Wire values for map buttons. `none` means the component shows no map button. */
export const MAP_FOCUS_KINDS = ['none', 'home', 'shelter', 'road', 'river', 'overview'] as const;

export const GENUI_LIMITS = {
  /** Visual aids per surface; one DecisionCards component may accompany them. */
  visualAids: 3,
  title: 60,
  label: 90,
  text: 160,
  criterion: 32,
  timeLabel: 18,
  treeNodes: 9,
  treeDepth: 3,
  flowSteps: 6,
  options: 3,
  criteria: 4,
  events: 6,
  checklistItems: 6,
  cards: 3,
  metrics: 6,
  factors: 3,
} as const;

/**
 * Scene updates a component may request. They move the camera or select a shelter route;
 * none of them changes water depth, rain or road blockages. Hazard changes only arrive
 * through the turn's sceneDirective, which the deterministic engine clamps.
 */
export type MapFocus =
  | { kind: 'home' }
  | { kind: 'river' }
  | { kind: 'overview' }
  | { kind: 'shelter'; shelterId: string }
  | { kind: 'road'; roadName: string };

interface ComponentBase {
  id: string;
  title: string;
}

export interface SimulationMetricsSpec extends ComponentBase {
  type: 'SimulationMetrics';
  metrics: MetricKey[];
  /** Shelter whose simulated route the route metrics describe; null means the highlighted route. */
  shelterId: string | null;
  why: string;
}

export interface DecisionTreeNode {
  id: string;
  /** Null only for the root question. Nodes always follow their parent (breadth-first order). */
  parentId: string | null;
  label: string;
  detail: string;
  tone: Tone;
  choiceId: string | null;
}

export interface DecisionTreeSpec extends ComponentBase {
  type: 'DecisionTree';
  nodes: DecisionTreeNode[];
}

export interface FlowStep {
  id: string;
  label: string;
  detail: string;
  status: FlowStatus;
  focus: MapFocus | null;
}

export interface FlowDiagramSpec extends ComponentBase {
  type: 'FlowDiagram';
  steps: FlowStep[];
}

export interface ComparisonAssessment {
  level: Assessment;
  note: string;
}

export interface ComparisonOption {
  id: string;
  label: string;
  choiceId: string | null;
  shelterId: string | null;
  /** One entry per criterion, in the same order; null when the model gave no valid assessment. */
  assessments: Array<ComparisonAssessment | null>;
}

export interface ComparisonCardSpec extends ComponentBase {
  type: 'ComparisonCard';
  criteria: string[];
  options: ComparisonOption[];
}

export interface TimelineEvent {
  id: string;
  timeLabel: string;
  label: string;
  detail: string;
  kind: TimelineKind;
  /** Set only for decision events; the renderer shows the recorded decision for this turn. */
  decisionTurn: number | null;
}

export interface ScenarioTimelineSpec extends ComponentBase {
  type: 'ScenarioTimeline';
  events: TimelineEvent[];
}

export interface ChecklistItem {
  id: string;
  label: string;
  detail: string;
}

export interface InteractiveChecklistSpec extends ComponentBase {
  type: 'InteractiveChecklist';
  items: ChecklistItem[];
  allowSubmit: boolean;
}

export interface DecisionCard {
  choiceId: string;
  gains: string;
  risks: string;
  factors: DecisionFactor[];
}

export interface DecisionCardsSpec extends ComponentBase {
  type: 'DecisionCards';
  cards: DecisionCard[];
}

export type GenUIComponent =
  | SimulationMetricsSpec
  | DecisionTreeSpec
  | FlowDiagramSpec
  | ComparisonCardSpec
  | ScenarioTimelineSpec
  | InteractiveChecklistSpec
  | DecisionCardsSpec;

/** Who composed a surface: the model, or SirenZero's prewritten guided fallback. */
export type GenUISource = 'ai' | 'guided';

/** A validated surface as held in rehearsal state and rendered by the client. */
export interface GenUISurface {
  source: GenUISource;
  components: GenUIComponent[];
}

/** Wire format: `{ id, component: { <CatalogName>: props } }`, as produced by the model. */
export interface GenUIWireComponent {
  id: string;
  component: Record<string, unknown>;
}

export interface GenUIWireSurface {
  catalogId: string;
  components: GenUIWireComponent[];
}

/** Facts a surface may reference. Anything not listed here is rejected or unlinked. */
export interface GenUIContext {
  phase: GenUIPhase;
  choiceIds: readonly string[];
  shelterIds: readonly string[];
  roadNames: readonly string[];
  /** Turn numbers that have a recorded user decision. */
  decisionTurns: readonly number[];
}

/** User interactions a rendered component can raise (A2UI "action" messages). */
export type GenUIAction =
  | { type: 'submit_choice'; choiceId: string }
  | { type: 'submit_checklist'; itemIds: string[] }
  | { type: 'map_focus'; focus: MapFocus };

export function isGenUIComponentType(value: unknown): value is GenUIComponentType {
  return typeof value === 'string' && (GENUI_COMPONENT_TYPES as readonly string[]).includes(value);
}
