import { ArrowDown, Ban, CircleCheck, CircleDot, type LucideIcon } from 'lucide-react';
import type { FlowDiagramSpec, FlowStatus } from '@/lib/genui/catalog';
import { MapButton } from './parts';
import type { GenUIViewProps } from './types';

const STATUS: Record<FlowStatus, { text: string; Icon: LucideIcon }> = {
  done: { text: 'Done', Icon: CircleCheck },
  now: { text: 'Now', Icon: CircleDot },
  next: { text: 'Next', Icon: ArrowDown },
  blocked: { text: 'Blocked', Icon: Ban },
};

export default function FlowDiagramView({ spec, bindings, caps, dispatch }: GenUIViewProps<FlowDiagramSpec>) {
  return (
    <ol className="genui-flow" role="list">
      {spec.steps.map((step, index) => {
        const { text, Icon } = STATUS[step.status];
        return (
          <li key={step.id} className="genui-flow__step" data-status={step.status}>
            <span className="genui-flow__marker" aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </span>
            <div className="genui-flow__body">
              <div className="genui-flow__head">
                <p className="genui-flow__label">{step.label}</p>
                <span className="genui-chip" data-status={step.status}>
                  <Icon size={11} aria-hidden="true" />
                  {text}
                </span>
              </div>
              {step.detail && <p className="genui-flow__detail">{step.detail}</p>}
              {step.focus && caps.focusMap && (
                <div className="genui-block__actions">
                  <MapButton focus={step.focus} bindings={bindings} dispatch={dispatch} />
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
