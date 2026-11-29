import {
  ASSESSMENTS,
  DECISION_FACTORS,
  FLOW_STATUSES,
  GENUI_CATALOG_ID,
  GENUI_COMPONENT_TYPES,
  GENUI_LIMITS as LIMITS,
  MAP_FOCUS_KINDS,
  METRIC_KEYS,
  PHASE_COMPONENTS,
  TIMELINE_KINDS,
  TONES,
  type ComparisonAssessment,
  type ComparisonCardSpec,
  type DecisionCardsSpec,
  type DecisionTreeNode,
  type DecisionTreeSpec,
  type FlowDiagramSpec,
  type GenUIComponent,
  type GenUIComponentType,
  type GenUIContext,
  type GenUIWireComponent,
  type GenUIWireSurface,
  type InteractiveChecklistSpec,
  type MapFocus,
  type ScenarioTimelineSpec,
  type SimulationMetricsSpec,
} from './catalog';
import type { RehearsalChoice } from '../geospatial/types';

type Data = Record<string, unknown>;

const DEFAULT_TITLES: Record<GenUIComponentType, string> = {
  SimulationMetrics: 'Simulation readings',
  DecisionTree: 'Decision paths',
  FlowDiagram: 'Order of actions',
  ComparisonCard: 'Compare options',
  ScenarioTimeline: 'How the scenario unfolded',
  InteractiveChecklist: 'Household checklist',
  DecisionCards: 'Trade-offs',
};

const MARKUP_TAG = /<\/?[a-z!][^<>]*>/gi;
const FORMAT_CHARS = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const MARKDOWN_MARKS = /\*\*|__|`+/g;
const NUMBER = String.raw`\d(?:[\d.,]*\d)?`;
const UNIT = String.raw`(?:mm|cm|km|m|metres?|meters?|ft|feet)(?![a-z0-9])`;
/** Depths and distances are simulation outputs, so model-written text may not state them. */
const MEASUREMENT = new RegExp(`${NUMBER}\\s?${UNIT}`, 'i');
const CONNECTORS = 'up to|from|to|of|at|about|around|over|above|below|under|nearly|almost|roughly|approximately|by';
/** A depth or distance (or range) with the words that only make sense alongside it. */
const MEASUREMENT_PHRASE = new RegExp(
  `(?:\\b(?:${CONNECTORS})\\s+)?[~≈]?${NUMBER}(?:\\s?(?:-|–|to)\\s?${NUMBER})?\\s?${UNIT}(?:\\s+(?:deep|high|long|away))?`,
  'gi'
);
const EDGE_CONNECTORS = new RegExp(
  `^(?:(?:${CONNECTORS})\\b\\s*|[-–,;:]\\s*)+|(?:\\s*[-–,;:]|\\s+(?:${CONNECTORS}))+(?=[.!?]?$)`,
  'gi'
);
/** Endings that show the sentence depended on the removed measurement. */
const DANGLING_END = /\b(?:a|an|the|is|are|was|were|be|reach(?:es|ing)?|hits?|exceeds?|nears?|with|and)[.!?]?$/i;

function isRecord(value: unknown): value is Data {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list(value: unknown, max: number): unknown[] {
  return Array.isArray(value) ? value.slice(0, max) : [];
}

/** Plain, single-line text: markup, control and bidi characters removed, length capped. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const text = value
    .normalize('NFC')
    .replace(MARKUP_TAG, ' ')
    .replace(FORMAT_CHARS, '')
    .replace(CONTROL_CHARS, ' ')
    .replace(MARKDOWN_MARKS, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Records why part of a component was dropped, as a short code without model text. */
type Note = (code: string) => void;

/**
 * Removes stated depths and distances, e.g. "Water rises to 1.4 m" becomes "Water rises".
 * Returns '' when the rest no longer stands on its own, e.g. "Floodwater reaches 1.4 m".
 */
export function withoutMeasurements(text: string): string {
  if (!MEASUREMENT.test(text)) return text;
  const rest = text
    .replace(MEASUREMENT_PHRASE, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?)])/g, '$1')
    .trim()
    .replace(EDGE_CONNECTORS, '')
    .trim();
  if (!rest || MEASUREMENT.test(rest) || rest.split(' ').length < 2 || DANGLING_END.test(rest)) return '';
  return /^[A-Z\d~≈]/.test(text) ? rest.charAt(0).toUpperCase() + rest.slice(1) : rest;
}

/** Model-written text, which may not state simulation measurements. */
function modelText(value: unknown, max: number, note?: Note, where?: string): string {
  const text = cleanText(value, max);
  if (!MEASUREMENT.test(text)) return text;
  const rest = withoutMeasurements(text);
  if (note && where) note(`${where}:${rest ? 'measurement_removed' : 'measurement'}`);
  return rest;
}

/** Like modelText, but a missing value is also noted because the item will be dropped. */
function requiredText(value: unknown, max: number, note: Note, where: string): string {
  const text = modelText(value, max, note, where);
  if (!text && !cleanText(value, max)) note(`${where}:missing`);
  return text;
}

export function containsMeasurement(text: string): boolean {
  return MEASUREMENT.test(text);
}

export function cleanId(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 40)
    .replace(/^[-_]+|[-_]+$/g, '');
}

function claimId(raw: unknown, used: Set<string>, fallback: string): string {
  const base = cleanId(raw) || fallback;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base.slice(0, 36)}-${n}`;
  used.add(id);
  return id;
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  if (typeof value !== 'string') return fallback;
  const needle = value.trim().toLowerCase();
  return (allowed as readonly string[]).includes(needle) ? (needle as T) : fallback;
}

function enumList<T extends string>(value: unknown, allowed: readonly T[], max: number): T[] {
  const out: T[] = [];
  for (const item of list(value, max * 3)) {
    const picked = pickEnum<T | ''>(item, allowed, '');
    if (picked && !out.includes(picked)) out.push(picked);
    if (out.length >= max) break;
  }
  return out;
}

function matchChoice(raw: unknown, ctx: GenUIContext): string | null {
  const id = cleanId(raw);
  return id && ctx.choiceIds.includes(id) ? id : null;
}

function matchExact(raw: unknown, allowed: readonly string[]): string | null {
  if (typeof raw !== 'string') return null;
  const needle = raw.trim();
  if (!needle) return null;
  return allowed.find((item) => item === needle) ?? allowed.find((item) => item.toLowerCase() === needle.toLowerCase()) ?? null;
}

function matchTurn(raw: unknown, ctx: GenUIContext): number | null {
  const turn = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
  return Number.isInteger(turn) && ctx.decisionTurns.includes(turn) ? turn : null;
}

function parseFocus(raw: unknown, ctx: GenUIContext): MapFocus | null {
  if (!isRecord(raw)) return null;
  const kind = pickEnum(raw.kind, MAP_FOCUS_KINDS, 'none');
  if (kind === 'home' || kind === 'river' || kind === 'overview') return { kind };
  if (kind === 'shelter') {
    const shelterId = matchExact(raw.ref, ctx.shelterIds);
    return shelterId ? { kind, shelterId } : null;
  }
  if (kind === 'road') {
    const roadName = matchExact(raw.ref, ctx.roadNames);
    return roadName ? { kind, roadName } : null;
  }
  return null;
}

function titleFor(type: GenUIComponentType, raw: unknown): string {
  return modelText(raw, LIMITS.title) || DEFAULT_TITLES[type];
}

function parseSimulationMetrics(id: string, p: Data, ctx: GenUIContext, note: Note): SimulationMetricsSpec | null {
  const metrics = enumList(p.metrics, METRIC_KEYS, LIMITS.metrics);
  if (metrics.length === 0) {
    note('metrics:none_valid');
    return null;
  }
  return {
    id,
    type: 'SimulationMetrics',
    title: titleFor('SimulationMetrics', p.title),
    metrics,
    shelterId: matchExact(p.shelterId, ctx.shelterIds),
    why: modelText(p.why, LIMITS.text, note, 'why'),
  };
}

/** Decision trees arrive as a flat adjacency list, like A2UI component trees. */
function parseDecisionTree(id: string, p: Data, ctx: GenUIContext, note: Note): DecisionTreeSpec | null {
  type Draft = DecisionTreeNode & { parentKey: string };
  const used = new Set<string>();
  const byRawId = new Map<string, string>();
  const drafts: Draft[] = [];
  list(p.nodes, LIMITS.treeNodes * 3).forEach((node, index) => {
    if (!isRecord(node)) return;
    const label = requiredText(node.label, LIMITS.label, note, 'node.label');
    if (!label) return;
    const rawKey = cleanId(node.id);
    const nodeId = claimId(node.id, used, `node-${index + 1}`);
    if (rawKey && !byRawId.has(rawKey)) byRawId.set(rawKey, nodeId);
    drafts.push({
      id: nodeId,
      parentId: null,
      parentKey: cleanId(node.parentId),
      label,
      detail: modelText(node.detail, LIMITS.text, note, 'node.detail'),
      tone: pickEnum(node.tone, TONES, 'neutral'),
      choiceId: matchChoice(node.choiceId, ctx),
    });
  });

  const root = drafts.find((draft) => !draft.parentKey);
  if (!root) {
    note('nodes:no_root');
    return null;
  }
  const children = new Map<string, Draft[]>();
  for (const draft of drafts) {
    if (draft === root) continue;
    if (!draft.parentKey) {
      note('node:extra_root');
      continue;
    }
    const parentId = byRawId.get(draft.parentKey);
    if (!parentId || parentId === draft.id) {
      note('node:unknown_parent');
      continue;
    }
    draft.parentId = parentId;
    children.set(parentId, [...(children.get(parentId) ?? []), draft]);
  }

  // Breadth-first from the single root: unreachable nodes, cycles and deep branches are dropped.
  const nodes: DecisionTreeNode[] = [];
  const queue: Array<{ node: Draft; depth: number }> = [{ node: root, depth: 0 }];
  while (queue.length > 0 && nodes.length < LIMITS.treeNodes) {
    const { node, depth } = queue.shift()!;
    const isRoot = node === root;
    nodes.push({
      id: node.id,
      parentId: isRoot ? null : node.parentId,
      label: node.label,
      detail: node.detail,
      tone: node.tone,
      choiceId: isRoot ? null : node.choiceId,
    });
    if (depth < LIMITS.treeDepth) {
      for (const child of children.get(node.id) ?? []) queue.push({ node: child, depth: depth + 1 });
    }
  }
  if (nodes.length < drafts.length) note('nodes:unreachable_or_over_limit');
  if (nodes.length < 2) return null;
  return { id, type: 'DecisionTree', title: titleFor('DecisionTree', p.title), nodes };
}

function parseFlowDiagram(id: string, p: Data, ctx: GenUIContext, note: Note): FlowDiagramSpec | null {
  const used = new Set<string>();
  const steps = list(p.steps, LIMITS.flowSteps * 2)
    .flatMap((step, index) => {
      if (!isRecord(step)) return [];
      const label = requiredText(step.label, LIMITS.label, note, 'step.label');
      if (!label) return [];
      return [{
        id: claimId(step.id, used, `step-${index + 1}`),
        label,
        detail: modelText(step.detail, LIMITS.text, note, 'step.detail'),
        status: pickEnum(step.status, FLOW_STATUSES, 'next'),
        focus: parseFocus(step.mapFocus, ctx),
      }];
    })
    .slice(0, LIMITS.flowSteps);
  if (steps.length < 2) {
    note('steps:too_few');
    return null;
  }
  return { id, type: 'FlowDiagram', title: titleFor('FlowDiagram', p.title), steps };
}

function parseAssessment(raw: unknown, note: Note): ComparisonAssessment | null {
  if (!isRecord(raw)) return null;
  const level = pickEnum<ComparisonAssessment['level'] | ''>(raw.level, ASSESSMENTS, '');
  return level ? { level, note: modelText(raw.note, LIMITS.label, note, 'assessment.note') } : null;
}

function parseComparisonCard(id: string, p: Data, ctx: GenUIContext, note: Note): ComparisonCardSpec | null {
  // Keep each criterion's original index so assessments stay aligned when one is dropped.
  const criteria: Array<{ text: string; index: number }> = [];
  list(p.criteria, LIMITS.criteria * 2).forEach((raw, index) => {
    const text = requiredText(raw, LIMITS.criterion, note, 'criterion');
    if (!text || criteria.length >= LIMITS.criteria) return;
    if (criteria.some((item) => item.text.toLowerCase() === text.toLowerCase())) return;
    criteria.push({ text, index });
  });
  if (criteria.length === 0) {
    note('criteria:none_valid');
    return null;
  }

  const used = new Set<string>();
  const linkedChoices = new Set<string>();
  const options = list(p.options, LIMITS.options * 2)
    .flatMap((option, index) => {
      if (!isRecord(option)) return [];
      const label = requiredText(option.label, LIMITS.label, note, 'option.label');
      if (!label) return [];
      let choiceId = matchChoice(option.choiceId, ctx);
      if (choiceId && linkedChoices.has(choiceId)) choiceId = null;
      if (choiceId) linkedChoices.add(choiceId);
      const raw = Array.isArray(option.assessments) ? option.assessments : [];
      return [{
        id: claimId(option.id, used, `option-${index + 1}`),
        label,
        choiceId,
        shelterId: matchExact(option.shelterId, ctx.shelterIds),
        assessments: criteria.map(({ index: criterionIndex }) => parseAssessment(raw[criterionIndex], note)),
      }];
    })
    .slice(0, LIMITS.options);
  if (options.length < 2) {
    note('options:too_few');
    return null;
  }
  return {
    id,
    type: 'ComparisonCard',
    title: titleFor('ComparisonCard', p.title),
    criteria: criteria.map((item) => item.text),
    options,
  };
}

function parseScenarioTimeline(id: string, p: Data, ctx: GenUIContext, note: Note): ScenarioTimelineSpec | null {
  const used = new Set<string>();
  const referencedTurns = new Set<number>();
  const events = list(p.events, LIMITS.events * 2)
    .flatMap((event, index) => {
      if (!isRecord(event)) return [];
      const kind = pickEnum(event.kind, TIMELINE_KINDS, 'next');
      // A decision event must point at a decision the resident actually recorded.
      const decisionTurn = kind === 'decision' ? matchTurn(event.decisionTurn, ctx) : null;
      if (kind === 'decision' && (decisionTurn === null || referencedTurns.has(decisionTurn))) {
        note(decisionTurn === null ? 'event:unrecorded_decision' : 'event:duplicate_decision');
        return [];
      }
      if (decisionTurn !== null) referencedTurns.add(decisionTurn);
      const label = kind === 'decision' ? modelText(event.label, LIMITS.label) : requiredText(event.label, LIMITS.label, note, 'event.label');
      if (!label && kind !== 'decision') return [];
      return [{
        id: claimId(event.id, used, `event-${index + 1}`),
        timeLabel: cleanText(event.timeLabel, LIMITS.timeLabel),
        label,
        detail: modelText(event.detail, LIMITS.text, note, 'event.detail'),
        kind,
        decisionTurn,
      }];
    })
    .slice(0, LIMITS.events);
  if (events.length < 2) {
    note('events:too_few');
    return null;
  }
  return { id, type: 'ScenarioTimeline', title: titleFor('ScenarioTimeline', p.title), events };
}

function parseInteractiveChecklist(id: string, p: Data, ctx: GenUIContext, note: Note): InteractiveChecklistSpec | null {
  const used = new Set<string>();
  const seen = new Set<string>();
  const items = list(p.items, LIMITS.checklistItems * 2)
    .flatMap((item, index) => {
      if (!isRecord(item)) return [];
      const label = requiredText(item.label, LIMITS.label, note, 'item.label');
      if (!label || seen.has(label.toLowerCase())) return [];
      seen.add(label.toLowerCase());
      return [{ id: claimId(item.id, used, `item-${index + 1}`), label, detail: modelText(item.detail, LIMITS.text, note, 'item.detail') }];
    })
    .slice(0, LIMITS.checklistItems);
  if (items.length < 2) {
    note('items:too_few');
    return null;
  }
  return {
    id,
    type: 'InteractiveChecklist',
    title: titleFor('InteractiveChecklist', p.title),
    items,
    allowSubmit: ctx.phase === 'step' && p.allowSubmit === true,
  };
}

function parseDecisionCards(id: string, p: Data, ctx: GenUIContext, note: Note): DecisionCardsSpec | null {
  const linked = new Set<string>();
  const cards = list(p.cards, LIMITS.cards * 2)
    .flatMap((card) => {
      if (!isRecord(card)) return [];
      const choiceId = matchChoice(card.choiceId, ctx);
      if (!choiceId || linked.has(choiceId)) {
        note(choiceId ? 'card:duplicate_choice' : 'card:unknown_choice');
        return [];
      }
      const gains = modelText(card.gains, LIMITS.text, note, 'card.gains');
      const risks = modelText(card.risks, LIMITS.text, note, 'card.risks');
      if (!gains && !risks) return [];
      linked.add(choiceId);
      return [{ choiceId, gains, risks, factors: enumList(card.factors, DECISION_FACTORS, LIMITS.factors) }];
    })
    .slice(0, LIMITS.cards);
  if (cards.length === 0) return null;
  return { id, type: 'DecisionCards', title: titleFor('DecisionCards', p.title), cards };
}

const PARSERS: { [K in GenUIComponentType]: (id: string, props: Data, ctx: GenUIContext, note: Note) => Extract<GenUIComponent, { type: K }> | null } = {
  SimulationMetrics: parseSimulationMetrics,
  DecisionTree: parseDecisionTree,
  FlowDiagram: parseFlowDiagram,
  ComparisonCard: parseComparisonCard,
  ScenarioTimeline: parseScenarioTimeline,
  InteractiveChecklist: parseInteractiveChecklist,
  DecisionCards: parseDecisionCards,
};

export interface ParsedSurface {
  components: GenUIComponent[];
  /** Short diagnostic codes for rejected parts. They never contain model text. */
  issues: string[];
}

/**
 * Validates an untrusted wire surface against the catalog and the facts in `ctx`.
 * Invalid parts are dropped or unlinked rather than repaired with invented content.
 */
export function parseSurface(raw: unknown, ctx: GenUIContext): ParsedSurface {
  const issues: string[] = [];
  if (raw === undefined || raw === null) return { components: [], issues };
  if (!isRecord(raw)) return { components: [], issues: ['surface_not_object'] };
  if (raw.catalogId !== undefined && raw.catalogId !== GENUI_CATALOG_ID) {
    return { components: [], issues: ['unknown_catalog'] };
  }
  if (!Array.isArray(raw.components)) return { components: [], issues: ['components_not_array'] };

  const allowed = PHASE_COMPONENTS[ctx.phase];
  const usedIds = new Set<string>();
  const usedTypes = new Set<GenUIComponentType>();
  const components: GenUIComponent[] = [];
  let visualAids = 0;
  raw.components.slice(0, (LIMITS.visualAids + 1) * 3).forEach((item, index) => {
    if (!isRecord(item) || !isRecord(item.component)) {
      issues.push('component_not_object');
      return;
    }
    const wrapper = item.component;
    const types = Object.keys(wrapper).filter(
      (key): key is GenUIComponentType =>
        (GENUI_COMPONENT_TYPES as readonly string[]).includes(key) && isRecord(wrapper[key])
    );
    if (types.length === 0) {
      issues.push('unknown_component');
      return;
    }
    if (types.length > 1) issues.push('multiple_component_keys');
    const type = types[0];
    if (!allowed.includes(type)) {
      issues.push(`not_in_phase:${type}`);
      return;
    }
    if (usedTypes.has(type)) {
      issues.push(`duplicate_type:${type}`);
      return;
    }
    const isVisualAid = type !== 'DecisionCards';
    if (isVisualAid && visualAids >= LIMITS.visualAids) {
      issues.push('too_many_components');
      return;
    }
    const id = claimId(item.id, usedIds, `${type.toLowerCase()}-${index + 1}`);
    const parsed = (PARSERS[type] as (id: string, props: Data, ctx: GenUIContext, note: Note) => GenUIComponent | null)(
      id,
      wrapper[type] as Data,
      ctx,
      (code) => issues.push(`${type}.${code}`)
    );
    if (!parsed) {
      issues.push(`invalid_props:${type}`);
      return;
    }
    usedTypes.add(type);
    if (isVisualAid) visualAids++;
    components.push(parsed);
  });
  return { components, issues };
}

function focusToWire(focus: MapFocus | null) {
  if (!focus) return { kind: 'none', ref: '' };
  if (focus.kind === 'shelter') return { kind: focus.kind, ref: focus.shelterId };
  if (focus.kind === 'road') return { kind: focus.kind, ref: focus.roadName };
  return { kind: focus.kind, ref: '' };
}

function componentToWire(component: GenUIComponent): GenUIWireComponent {
  const wrap = (props: Data): GenUIWireComponent => ({ id: component.id, component: { [component.type]: props } });
  switch (component.type) {
    case 'SimulationMetrics':
      return wrap({ title: component.title, metrics: component.metrics, shelterId: component.shelterId ?? '', why: component.why });
    case 'DecisionTree':
      return wrap({
        title: component.title,
        nodes: component.nodes.map((node) => ({ ...node, parentId: node.parentId ?? '', choiceId: node.choiceId ?? '' })),
      });
    case 'FlowDiagram':
      return wrap({
        title: component.title,
        steps: component.steps.map(({ focus, ...step }) => ({ ...step, mapFocus: focusToWire(focus) })),
      });
    case 'ComparisonCard':
      return wrap({
        title: component.title,
        criteria: component.criteria,
        options: component.options.map((option) => ({
          ...option,
          choiceId: option.choiceId ?? '',
          shelterId: option.shelterId ?? '',
          assessments: option.assessments.map((item) => item ?? { level: '', note: '' }),
        })),
      });
    case 'ScenarioTimeline':
      return wrap({
        title: component.title,
        events: component.events.map((event) => ({ ...event, decisionTurn: event.decisionTurn ?? 0 })),
      });
    case 'InteractiveChecklist':
      return wrap({ title: component.title, items: component.items, allowSubmit: component.allowSubmit });
    case 'DecisionCards':
      return wrap({ title: component.title, cards: component.cards });
  }
}

/** Serializes validated components back to the wire format for the browser to re-validate. */
export function toWireSurface(components: readonly GenUIComponent[]): GenUIWireSurface {
  return { catalogId: GENUI_CATALOG_ID, components: components.map(componentToWire) };
}

/** Gives each choice a clean, unique id so components can reference it. */
export function normalizeChoices(raw: unknown): RehearsalChoice[] {
  const used = new Set<string>();
  return list(raw, 6).flatMap((choice, index) => {
    if (!isRecord(choice)) return [];
    const label = cleanText(choice.label, 140);
    if (!label) return [];
    return [{ id: claimId(choice.id, used, `option-${index + 1}`), label, detail: cleanText(choice.detail, 180) }];
  });
}
