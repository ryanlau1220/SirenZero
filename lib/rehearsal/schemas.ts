import { z } from 'zod';
import { GENUI_COMPONENT_TYPES, GENUI_LIMITS } from '../genui/catalog';
import { MAX_DECISION_CHARS } from './limits';

/** 3 agent turns plus 3 user turns, with headroom. */
const MAX_HISTORY_TURNS = 12;

const text = (max: number) => z.string().trim().max(max);
const requiredText = (max: number) => text(max).min(1);

// ---------------------------------------------------------------------------
// Request from the browser. Unknown keys are stripped; everything that reaches the prompt is bounded.
// ---------------------------------------------------------------------------

const locationContextSchema = z.object({
  name: requiredText(120),
  region: text(160),
  homeLabel: text(160),
  waterways: z.array(text(120)).max(40),
  majorRoads: z.array(requiredText(120)).max(20),
  reliefCentres: z.array(z.object({ id: requiredText(80), name: requiredText(160) })).max(10),
  exposedBuildings: z.number().int().min(0).max(100_000),
  floodedRoads: z.number().int().min(0).max(100_000),
  nearestRouteSummary: text(400),
  /** Per-shelter route facts from the routing engine, computed before this turn's scene update. */
  routeOptions: z
    .array(
      z.object({
        shelterId: requiredText(80),
        shelterName: requiredText(160),
        status: z.enum(['clear', 'disrupted', 'no_connected_route', 'no_road_access']),
        distanceMeters: z.number().min(0).max(100_000).nullable(),
        warningReason: text(300).optional(),
      })
    )
    .max(10)
    .optional(),
});

const disasterStateSchema = z.object({
  scenario: z.enum(['calm', 'flash_flood', 'road_blockage', 'monsoon_surge']),
  floodDepth: z.number().min(0).max(2.5),
  rainIntensity: z.number().min(0).max(1),
  trafficDensity: z.number().min(0).max(5),
  blockedRoadIds: z.array(text(80)).max(500),
  blockages: z.array(z.object({ roadName: text(160) })).max(50),
  highlightedShelterId: text(80).nullable(),
});

const profileSchema = z.object({
  householdSize: z.number().int().min(1).max(30),
  hasElderlyOrChildren: z.boolean(),
  transportMode: z.enum(['car', 'motorcycle', 'on_foot']),
  hasEmergencyKit: z.boolean(),
});

const historyTurnSchema = z.object({
  id: text(80),
  stepNumber: z.number().int().min(0).max(MAX_HISTORY_TURNS),
  role: z.enum(['agent', 'user']),
  alertLevel: z.enum(['Advisory', 'Warning', 'Danger']).optional(),
  sirenTitle: text(160).optional(),
  narrative: text(1500),
  selectedChoiceLabel: text(MAX_DECISION_CHARS).optional(),
  decisionSource: z.enum(['choice', 'custom', ...GENUI_COMPONENT_TYPES]).optional(),
  /** Only component types are kept: the prompt notes which visual aids a turn showed. */
  ui: z
    .object({ components: z.array(z.object({ type: z.enum(GENUI_COMPONENT_TYPES) })).max(GENUI_LIMITS.visualAids + 1) })
    .optional(),
});

export const rehearsalRequestSchema = z.object({
  action: z.enum(['start', 'respond', 'report']),
  locationContext: locationContextSchema,
  disasterState: disasterStateSchema,
  profile: profileSchema,
  scenarioTheme: requiredText(200),
  history: z.array(historyTurnSchema).max(MAX_HISTORY_TURNS),
  userDecision: text(MAX_DECISION_CHARS).optional(),
});

export type RehearsalRequest = z.infer<typeof rehearsalRequestSchema>;

// ---------------------------------------------------------------------------
// Model output. Parsed strictly; a response that fails is retried on the next model, then replaced
// by the guided fallback.
// ---------------------------------------------------------------------------

const choiceSchema = z.object({
  id: requiredText(60),
  label: requiredText(120),
  detail: text(200),
});

/**
 * A scenario step. `blockRoadName` and `highlightShelterId` must name something supplied in the
 * request (or be empty), so the narrative never describes a road or shelter the scene cannot show.
 */
export function stepResponseSchema(context: { majorRoads: string[]; shelterIds: string[] }) {
  const roads = new Set(context.majorRoads);
  const shelters = new Set(context.shelterIds);
  return z.object({
    alertLevel: z.enum(['Advisory', 'Warning', 'Danger']),
    sirenTitle: requiredText(120),
    critique: text(800),
    consequence: text(600),
    narrative: requiredText(800),
    choices: z
      .array(choiceSchema)
      .length(3)
      .refine((choices) => new Set(choices.map((c) => c.id)).size === choices.length, 'Choice ids must be unique'),
    sceneDirective: z.object({
      setFloodDepth: z.number().min(0).max(2.5),
      blockRoadName: text(120).refine((name) => name === '' || roads.has(name), 'Unknown road name'),
      highlightShelterId: text(80).refine((id) => id === '' || shelters.has(id), 'Unknown shelter id'),
      rainIntensity: z.number().min(0).max(1),
    }),
  });
}

export const reportResponseSchema = z.object({
  readinessSummary: requiredText(1200),
  strengths: z.array(requiredText(300)).max(5),
  gaps: z
    .array(
      z.object({
        category: z.enum(['Timing', 'Route Awareness', 'Household Readiness', 'Shelter Knowledge']),
        severity: z.enum(['High', 'Medium', 'Low']),
        finding: requiredText(400),
        actionItem: requiredText(400),
      })
    )
    .min(1)
    .max(6),
  householdChecklist: z.array(requiredText(300)).min(1).max(8),
});
