/**
 * Agent-side half of the generative UI catalog: the Gemini response schema and the prompt
 * guide. Server use only (it imports the Gemini SDK).
 */
import { Type, type Schema } from '@google/genai';
import {
  ASSESSMENTS,
  DECISION_FACTORS,
  FLOW_STATUSES,
  MAP_FOCUS_KINDS,
  METRIC_KEYS,
  PHASE_COMPONENTS,
  TIMELINE_KINDS,
  TONES,
  type GenUIComponentType,
  type GenUIPhase,
} from './catalog';

const text = (description: string): Schema => ({ type: Type.STRING, description });
const choice = (values: readonly string[], description: string): Schema => ({
  type: Type.STRING,
  format: 'enum',
  enum: [...values],
  description,
});
const object = (properties: Record<string, Schema>, description?: string): Schema => ({
  type: Type.OBJECT,
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
});
const array = (items: Schema, description: string): Schema => ({ type: Type.ARRAY, items, description });

const TITLE = text('Short heading, at most 6 words.');
const NO_NUMBERS = 'Describe water and distances in words, never with numbers.';
const ITEM_ID = text('Short unique id, lowercase letters, digits and hyphens.');
const CHOICE_REF = text('Id of one of this turn\'s choices, or empty string.');
const SHELTER_REF = text('Id of one simulated shelter, or empty string.');
const MAP_FOCUS = object(
  {
    kind: choice(MAP_FOCUS_KINDS, 'Map button target; "none" for no button.'),
    ref: text('Shelter id for "shelter", exact road name for "road", otherwise empty string.'),
  },
  'Optional map button for this step.'
);

const COMPONENT_SCHEMAS: Record<GenUIComponentType, Schema> = {
  SimulationMetrics: object(
    {
      title: TITLE,
      metrics: array(choice(METRIC_KEYS, 'Metric key.'), '2-4 readings that matter for the next decision. The simulation fills in the values.'),
      shelterId: text('Simulated shelter id the route_* readings describe, or empty string for the highlighted route.'),
      why: text('One sentence on why these readings matter for this household, without numbers.'),
    },
    'Readings calculated by the simulation.'
  ),
  DecisionTree: object(
    {
      title: TITLE,
      nodes: array(
        object({
          id: ITEM_ID,
          parentId: text('Id of the parent node; empty string only for the first (root) node.'),
          label: text(`Question, option or possible consequence (max 12 words). ${NO_NUMBERS}`),
          detail: text('Optional nuance (max 20 words) or empty string.'),
          tone: choice(TONES, 'neutral, caution or critical.'),
          choiceId: CHOICE_REF,
        }),
        'Flat list of 4-9 nodes: the root question first, option nodes under the root, possible consequences under options.'
      ),
    },
    'A decision whose options lead to different hypothetical consequences.'
  ),
  FlowDiagram: object(
    {
      title: TITLE,
      steps: array(
        object({
          id: ITEM_ID,
          label: text(`Action, at most 8 words. ${NO_NUMBERS}`),
          detail: text('Why this step comes here (max 18 words) or empty string.'),
          status: choice(FLOW_STATUSES, 'done, now, next or blocked.'),
          mapFocus: MAP_FOCUS,
        }),
        '2-5 steps in order.'
      ),
    },
    'Order of actions when sequence matters.'
  ),
  ComparisonCard: object(
    {
      title: TITLE,
      criteria: array(text('Criterion, 1-3 words.'), '2-4 criteria such as Time, Water exposure, Household fit.'),
      options: array(
        object({
          id: ITEM_ID,
          label: text('Option name, at most 8 words.'),
          choiceId: CHOICE_REF,
          shelterId: SHELTER_REF,
          assessments: array(
            object({
              level: choice(ASSESSMENTS, 'strength, tradeoff or concern.'),
              note: text('At most 12 words.'),
            }),
            'Exactly one assessment per criterion, in criteria order.'
          ),
        }),
        '2-3 options.'
      ),
    },
    'Options assessed side by side.'
  ),
  ScenarioTimeline: object(
    {
      title: TITLE,
      events: array(
        object({
          id: ITEM_ID,
          timeLabel: text('Relative time such as "Turn 1", "Now" or "Next".'),
          label: text(`What happened or may happen (max 12 words), e.g. "Water reaches doorsteps". For decision events, the situation the decision answered. ${NO_NUMBERS}`),
          detail: text(`One-line reflection on what it protected or risked (max 20 words), not a restatement; or empty string. ${NO_NUMBERS}`),
          kind: choice(TIMELINE_KINDS, 'alert, decision, escalation or next.'),
          decisionTurn: {
            type: Type.INTEGER,
            description: 'For kind "decision": the turn number of a recorded decision. Otherwise 0.',
          },
        }),
        '2-6 events in order.'
      ),
    },
    'How recorded decisions connect to the scenario.'
  ),
  InteractiveChecklist: object(
    {
      title: TITLE,
      items: array(
        object({
          id: ITEM_ID,
          label: text('Concrete action, at most 9 words.'),
          detail: text('Household-specific reason (max 16 words) or empty string.'),
        }),
        '3-5 items.'
      ),
      allowSubmit: { type: Type.BOOLEAN, description: 'True if the resident may submit ticked items as their decision.' },
    },
    'Household actions the resident can tick.'
  ),
  DecisionCards: object(
    {
      title: TITLE,
      cards: array(
        object({
          choiceId: text('Id of one of this turn\'s choices.'),
          gains: text('What this option may help with (max 16 words).'),
          risks: text('What could go wrong or is easy to overlook (max 16 words).'),
          factors: array(choice(DECISION_FACTORS, 'Factor.'), '0-3 factors.'),
        }),
        'One card per choice.'
      ),
    },
    'Trade-offs for each choice.'
  ),
};

/** Response schema for `ui`, generated from the catalog entries allowed in this phase. */
export function buildSurfaceSchema(phase: GenUIPhase): Schema {
  const allowed = PHASE_COMPONENTS[phase];
  return {
    type: Type.OBJECT,
    description: 'Visual guide composed only from the SirenZero component catalog.',
    properties: {
      components: {
        type: Type.ARRAY,
        description:
          phase === 'step'
            ? 'Components in display order: 1-3 visual aids plus DecisionCards.'
            : '1-2 debrief components in display order.',
        items: {
          type: Type.OBJECT,
          properties: {
            id: text('Unique component id such as "tree-1".'),
            component: {
              type: Type.OBJECT,
              description: 'Exactly one key: the catalog component name, holding its properties.',
              properties: Object.fromEntries(allowed.map((type) => [type, COMPONENT_SCHEMAS[type]])),
            },
          },
          required: ['id', 'component'],
        },
      },
    },
    required: ['components'],
  };
}

export const GENUI_SYSTEM_GUIDE = `VISUAL GUIDE (generative UI):
Besides the text fields, compose "ui": a short list of components from the SirenZero catalog. The app renders each one with its own trusted, accessible components. Supply plain data only, never HTML, Markdown, code, links or styling.
- Choose components that fit THIS neighbourhood, household profile, simulated conditions and the resident's previous decisions. Fewer, well-chosen components are better.
- Never write depths, distances, travel times, counts or percentages in ui text; describe them qualitatively instead (e.g. "water reaches doorsteps", "a longer walk"). The app discards ui text that states depths or distances. SimulationMetrics displays values the simulation calculates after your sceneDirective.
- Reference only supplied ids: choiceId must be one of this turn's choice ids, shelterId one of the simulated shelter ids, road names exactly as listed. Use empty strings, 0 or kind "none" when there is no reference.
- The safety rules above apply to ui text too: everything is hypothetical, never call a route, shelter or option safe, never invent local facts or decisions.
Catalog:
- SimulationMetrics: 2-4 metric keys that matter for the next decision (route_* readings describe the simulated route to shelterId).
- DecisionTree: when options lead to diverging consequences, e.g. a blocked road forcing a route choice. Root question first; option nodes under it (link choiceId); possible consequences under options.
- FlowDiagram: 2-5 steps when the order of actions matters, with status and an optional map button.
- ComparisonCard: 2-3 options (choices or simulated shelters) assessed on 2-4 short criteria, one assessment per criterion.
- ScenarioTimeline: connect recorded decisions (kind "decision" with decisionTurn) to alerts and escalation. The app shows the resident's recorded words for decision events, so use detail for a short reflection. Never invent decisions.
- InteractiveChecklist: 3-5 concrete household actions, e.g. medicines, documents, power, helping relatives. allowSubmit true lets the resident submit ticked items as their decision.
- DecisionCards: one card per choice with gains, risks and up to 3 factors.`;

export function surfaceInstruction(action: 'start' | 'respond' | 'report'): string {
  if (action === 'start') {
    return 'Compose ui for the opening warning: 1-2 visual aids suited to this household and the initial conditions (for example an InteractiveChecklist if the household lacks a grab-bag or includes elderly relatives or young children), plus DecisionCards for the 3 choices.';
  }
  if (action === 'respond') {
    return 'Compose ui that responds to the latest decision and the escalation: 1-2 visual aids, plus DecisionCards for the 3 new choices. Prefer component types not used in the previous turn unless one is clearly the most useful; from Turn 2 a ScenarioTimeline can connect earlier decisions to what is happening now.';
  }
  return 'Compose ui for the debrief: one ScenarioTimeline linking each recorded decision (kind "decision" with its decisionTurn) to the alert or escalation around it, with a one-line reflection in detail. Add at most one other component, only if it clearly helps.';
}
