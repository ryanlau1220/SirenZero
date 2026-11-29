import { Clock, Siren, TriangleAlert, UserRound, type LucideIcon } from 'lucide-react';
import type { ScenarioTimelineSpec, TimelineKind } from '@/lib/genui/catalog';
import type { GenUIViewProps } from './types';

const KINDS: Record<TimelineKind, { text: string; Icon: LucideIcon }> = {
  alert: { text: 'Simulated alert', Icon: Siren },
  decision: { text: 'Your decision', Icon: UserRound },
  escalation: { text: 'Escalation', Icon: TriangleAlert },
  next: { text: 'Coming up', Icon: Clock },
};

export default function ScenarioTimelineView({ spec, bindings }: GenUIViewProps<ScenarioTimelineSpec>) {
  return (
    <ol className="genui-timeline" role="list">
      {spec.events.map((event) => {
        // Decision events always show what the resident actually recorded, never model text.
        const recorded = event.decisionTurn !== null ? bindings.decisions[event.decisionTurn] : undefined;
        if (event.kind === 'decision' && !recorded) return null;
        const { text, Icon } = KINDS[event.kind];
        const time = event.timeLabel || (event.decisionTurn !== null ? `Turn ${event.decisionTurn}` : '');
        return (
          <li key={event.id} className="genui-timeline__event" data-kind={event.kind}>
            <span className="genui-timeline__time">{time}</span>
            <span className="genui-timeline__dot" aria-hidden="true" />
            <div className="genui-timeline__body">
              <span className="genui-timeline__kind">
                <Icon size={11} aria-hidden="true" />
                {text}
              </span>
              {event.kind === 'decision' ? (
                <>
                  {event.label && <p className="genui-timeline__context">{event.label}</p>}
                  <p className="genui-timeline__label">
                    <q>{recorded}</q>
                  </p>
                </>
              ) : (
                <p className="genui-timeline__label">{event.label}</p>
              )}
              {event.detail && <p className="genui-timeline__detail">{event.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
