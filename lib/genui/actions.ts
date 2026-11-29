import type { GenUIAction, GenUIComponent, GenUIComponentType, MapFocus } from './catalog';
import type { RehearsalChoice } from '../geospatial/types';
import { MAX_DECISION_CHARS } from '../rehearsal/limits';

/** State the app checks before honouring an action raised by a rendered component. */
export interface ActionContext {
  /** True only for the latest turn of an active rehearsal while no request is pending. */
  decisionsOpen: boolean;
  choices: readonly RehearsalChoice[];
  shelterIds: readonly string[];
  roadNames: readonly string[];
}

export type ResolvedAction =
  | { kind: 'decision'; text: string; source: GenUIComponentType }
  | { kind: 'scene'; focus: MapFocus };

/** Choice ids a component itself offers; an action may only submit one of these. */
export function offeredChoiceIds(component: GenUIComponent): string[] {
  switch (component.type) {
    case 'DecisionTree':
      return component.nodes.flatMap((node) => (node.choiceId ? [node.choiceId] : []));
    case 'ComparisonCard':
      return component.options.flatMap((option) => (option.choiceId ? [option.choiceId] : []));
    case 'DecisionCards':
      return component.cards.map((card) => card.choiceId);
    default:
      return [];
  }
}

/** Map targets a component itself offers; an action may only request one of these. */
export function offeredFocuses(component: GenUIComponent): MapFocus[] {
  switch (component.type) {
    case 'FlowDiagram':
      return component.steps.flatMap((step) => (step.focus ? [step.focus] : []));
    case 'ComparisonCard':
      return component.options.flatMap((option) =>
        option.shelterId ? [{ kind: 'shelter' as const, shelterId: option.shelterId }] : []
      );
    case 'SimulationMetrics':
      return component.shelterId ? [{ kind: 'shelter', shelterId: component.shelterId }] : [];
    default:
      return [];
  }
}

export function sameFocus(a: MapFocus, b: MapFocus): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'shelter' && b.kind === 'shelter') return a.shelterId === b.shelterId;
  if (a.kind === 'road' && b.kind === 'road') return a.roadName === b.roadName;
  return true;
}

export function isFocusAvailable(focus: MapFocus, ctx: Pick<ActionContext, 'shelterIds' | 'roadNames'>): boolean {
  if (focus.kind === 'shelter') return ctx.shelterIds.includes(focus.shelterId);
  if (focus.kind === 'road') return ctx.roadNames.includes(focus.roadName);
  return true;
}

/**
 * Decision text is built only from validated item labels, never from the action payload.
 * Labels that would push it past the request limit are left out.
 */
export function composeChecklistDecision(labels: readonly string[]): string {
  let text = 'My next steps:';
  labels.forEach((label, index) => {
    const next = `${text}${index === 0 ? ' ' : '; '}${label}`;
    if (next.length < MAX_DECISION_CHARS) text = next;
  });
  return `${text}.`;
}

/**
 * Resolves an action against the component that raised it and the current app state.
 * Returns null for anything the component did not offer or the rehearsal does not allow.
 */
export function resolveAction(
  component: GenUIComponent | undefined,
  action: GenUIAction,
  ctx: ActionContext
): ResolvedAction | null {
  if (!component) return null;
  switch (action.type) {
    case 'submit_choice': {
      if (!ctx.decisionsOpen || !offeredChoiceIds(component).includes(action.choiceId)) return null;
      const choice = ctx.choices.find((item) => item.id === action.choiceId);
      return choice ? { kind: 'decision', text: choice.label, source: component.type } : null;
    }
    case 'submit_checklist': {
      if (!ctx.decisionsOpen || component.type !== 'InteractiveChecklist' || !component.allowSubmit) return null;
      const picked = new Set(action.itemIds);
      const labels = component.items.filter((item) => picked.has(item.id)).map((item) => item.label);
      return labels.length > 0
        ? { kind: 'decision', text: composeChecklistDecision(labels), source: component.type }
        : null;
    }
    case 'map_focus': {
      const offered = offeredFocuses(component).some((focus) => sameFocus(focus, action.focus));
      return offered && isFocusAvailable(action.focus, ctx) ? { kind: 'scene', focus: action.focus } : null;
    }
    default:
      return null;
  }
}
