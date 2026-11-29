import type { GenUIContext, GenUIPhase } from '../genui/catalog';
import { normalizeChoices, parseSurface, toWireSurface } from '../genui/validate';
import type { GeoEnvironment, RehearsalTurn } from '../geospatial/types';

/** Road names offered to the model; shared so the server and browser validate alike. */
export function majorRoadNames(environment: Pick<GeoEnvironment, 'roads'>): string[] {
  return environment.roads
    .filter((road) => (road.roadClass === 'primary' || road.roadClass === 'secondary') && road.name)
    .map((road) => road.name)
    .filter((name, index, all) => all.indexOf(name) === index)
    .slice(0, 8);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
}

/** Turn numbers of decisions the resident actually recorded. */
export function recordedDecisionTurns(history: unknown): number[] {
  if (!Array.isArray(history)) return [];
  const turns = history.flatMap((turn) =>
    turn && typeof turn === 'object' && (turn as RehearsalTurn).role === 'user' && Number.isInteger((turn as RehearsalTurn).stepNumber)
      ? [(turn as RehearsalTurn).stepNumber]
      : []
  );
  return [...new Set(turns)];
}

export function buildGenUIContext(input: {
  phase: GenUIPhase;
  choiceIds?: readonly string[];
  shelterIds: unknown;
  roadNames: unknown;
  history: unknown;
}): GenUIContext {
  return {
    phase: input.phase,
    choiceIds: input.phase === 'step' ? [...(input.choiceIds ?? [])] : [],
    shelterIds: strings(input.shelterIds),
    roadNames: strings(input.roadNames),
    decisionTurns: recordedDecisionTurns(input.history),
  };
}

export interface RehearsalResultRequest {
  action: 'start' | 'respond' | 'report';
  locationContext: { reliefCentres?: Array<{ id: string }>; majorRoads?: string[] };
  history: unknown;
}

/** Context for the request as sent to the server; mirrors what the browser builds. */
export function requestGenUIContext(request: RehearsalResultRequest, choiceIds: readonly string[] = []): GenUIContext {
  const shelters = Array.isArray(request.locationContext?.reliefCentres) ? request.locationContext.reliefCentres : [];
  return buildGenUIContext({
    phase: request.action === 'report' ? 'report' : 'step',
    choiceIds,
    shelterIds: shelters.map((shelter) => shelter?.id),
    roadNames: request.locationContext?.majorRoads,
    history: request.history,
  });
}

/**
 * Normalizes choice ids and replaces the model's `ui` with its validated form, so the
 * browser only ever receives catalog components that passed validation.
 */
export function finalizeRehearsalResult(request: RehearsalResultRequest, result: object) {
  const data = result as Record<string, unknown>;
  const choices = request.action === 'report' ? undefined : normalizeChoices(data.choices);
  const ctx = requestGenUIContext(request, choices?.map((choice) => choice.id));
  const { components, issues } = parseSurface(data.ui, ctx);
  const finalized: Record<string, unknown> = { ...data, ui: components.length > 0 ? toWireSurface(components) : undefined };
  if (choices) finalized.choices = choices;
  return { result: finalized, issues };
}
