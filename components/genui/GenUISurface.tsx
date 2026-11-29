'use client';

import { Component, useId, type ComponentType, type ReactNode } from 'react';
import { Calculator, GitBranch, History, ListChecks, Scale, Workflow, type LucideIcon } from 'lucide-react';
import type { GenUIAction, GenUIComponent, GenUIComponentType, GenUISource, GenUISurface } from '@/lib/genui/catalog';
import ComparisonCardView from './ComparisonCardView';
import DecisionTreeView from './DecisionTreeView';
import FlowDiagramView from './FlowDiagramView';
import InteractiveChecklistView from './InteractiveChecklistView';
import ScenarioTimelineView from './ScenarioTimelineView';
import SimulationMetricsView from './SimulationMetricsView';
import type { GenUIBindings, GenUIViewProps } from './types';

type RegisteredType = Exclude<GenUIComponentType, 'DecisionCards'>;

/**
 * The component registry: the only code that can render a catalog entry. DecisionCards
 * annotate the turn's choices, so DecisionDeck renders them alongside the choice list.
 */
const REGISTRY: { [K in RegisteredType]: { View: ComponentType<GenUIViewProps<Extract<GenUIComponent, { type: K }>>>; eyebrow: string; Icon: LucideIcon } } = {
  SimulationMetrics: { View: SimulationMetricsView, eyebrow: 'SIMULATION READINGS', Icon: Calculator },
  DecisionTree: { View: DecisionTreeView, eyebrow: 'DECISION PATHS', Icon: GitBranch },
  FlowDiagram: { View: FlowDiagramView, eyebrow: 'ACTION FLOW', Icon: Workflow },
  ComparisonCard: { View: ComparisonCardView, eyebrow: 'COMPARISON', Icon: Scale },
  ScenarioTimeline: { View: ScenarioTimelineView, eyebrow: 'SCENARIO TIMELINE', Icon: History },
  InteractiveChecklist: { View: InteractiveChecklistView, eyebrow: 'CHECKLIST', Icon: ListChecks },
};

function isRegistered(component: GenUIComponent): component is Extract<GenUIComponent, { type: RegisteredType }> {
  return Object.prototype.hasOwnProperty.call(REGISTRY, component.type);
}

/** Labels who produced each part: model narrative versus deterministic simulation values. */
function provenance(type: GenUIComponentType, source: GenUISource): string {
  if (type === 'SimulationMetrics') return source === 'ai' ? 'AI-SELECTED · SIMULATION VALUES' : 'SIMULATION VALUES';
  return source === 'ai' ? 'AI-COMPOSED · HYPOTHETICAL' : 'PREWRITTEN GUIDE';
}

class GenUIBoundary extends Component<{ type: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Generative UI component failed to render', {
      type: this.props.type,
      errorName: error instanceof Error ? error.name : 'unknown',
    });
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const NO_VALUE: readonly string[] = [];

export interface GenUISurfaceProps {
  surfaceId: string;
  surface: GenUISurface;
  /** interactive: latest turn; readonly: earlier turns and the debrief; preview: still streaming. */
  mode: 'interactive' | 'readonly' | 'preview';
  bindings: GenUIBindings;
  data?: Readonly<Record<string, string[]>>;
  onDataChange?: (key: string, value: string[]) => void;
  onAction?: (surfaceId: string, componentId: string, action: GenUIAction) => void;
}

export function surfaceDataKey(surfaceId: string, componentId: string): string {
  return `${surfaceId}/${componentId}`;
}

export default function GenUISurfaceView({ surfaceId, surface, mode, bindings, data, onDataChange, onAction }: GenUISurfaceProps) {
  const baseId = useId();
  const components = surface.components.filter(isRegistered);
  if (components.length === 0) return null;
  const caps = { decide: mode === 'interactive', focusMap: mode !== 'preview', preview: mode === 'preview' };

  return (
    <div className="genui-surface" data-genui-surface={surfaceId} data-source={surface.source}>
      {components.map((spec) => {
        const { View, eyebrow, Icon } = REGISTRY[spec.type] as {
          View: ComponentType<GenUIViewProps<GenUIComponent>>;
          eyebrow: string;
          Icon: LucideIcon;
        };
        const headingId = `${baseId}-${spec.id}`;
        const key = surfaceDataKey(surfaceId, spec.id);
        return (
          <GenUIBoundary key={spec.id} type={spec.type}>
            <article className="genui-block" data-genui={spec.type} aria-labelledby={headingId}>
              <div className="genui-block__header">
                <span className="genui-block__eyebrow">
                  <Icon size={12} aria-hidden="true" />
                  {eyebrow}
                </span>
                <span className="genui-block__source">{provenance(spec.type, surface.source)}</span>
              </div>
              <h3 id={headingId} className="genui-block__title">
                {spec.title}
              </h3>
              <View
                spec={spec}
                source={surface.source}
                headingId={headingId}
                bindings={bindings}
                caps={caps}
                dispatch={(action) => onAction?.(surfaceId, spec.id, action)}
                value={data?.[key] ?? NO_VALUE}
                onValueChange={(value) => onDataChange?.(key, value)}
              />
            </article>
          </GenUIBoundary>
        );
      })}
    </div>
  );
}
