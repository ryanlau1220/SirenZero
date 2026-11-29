import { CircleCheck, Route, Scale, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Assessment, ComparisonCardSpec } from '@/lib/genui/catalog';
import { ROUTE_STATUS_TEXT, formatDistance, routeFor } from '@/lib/genui/metrics';
import { ChoiceTag, ChooseButton, MapButton } from './parts';
import type { GenUIViewProps } from './types';

const LEVELS: Record<Assessment, { text: string; Icon: LucideIcon }> = {
  strength: { text: 'Strength', Icon: CircleCheck },
  tradeoff: { text: 'Trade-off', Icon: Scale },
  concern: { text: 'Concern', Icon: TriangleAlert },
};

export default function ComparisonCardView({ spec, bindings, caps, dispatch }: GenUIViewProps<ComparisonCardSpec>) {
  return (
    <ul className="genui-compare" role="list">
      {spec.options.map((option) => {
        // Route facts come from the routing engine; the model only names the shelter.
        const route = option.shelterId && !caps.preview ? routeFor(bindings.snapshot, option.shelterId) : null;
        return (
          <li key={option.id} className="genui-compare__option">
            <div className="genui-compare__head">
              <p className="genui-compare__label">{option.label}</p>
              {option.choiceId && <ChoiceTag choiceId={option.choiceId} bindings={bindings} />}
            </div>
            {route && (
              <p className="genui-compare__route" data-status={route.status === 'clear' ? 'clear' : 'caution'}>
                <Route size={12} aria-hidden="true" />
                <span>
                  Simulated route: {route.distanceMeters === null ? '' : `${formatDistance(route.distanceMeters)} · `}
                  {ROUTE_STATUS_TEXT[route.status]}
                </span>
              </p>
            )}
            <dl className="genui-compare__criteria">
              {spec.criteria.map((criterion, index) => {
                const assessment = option.assessments[index];
                const level = assessment ? LEVELS[assessment.level] : null;
                return (
                  <div key={criterion} data-level={assessment?.level}>
                    <dt>{criterion}</dt>
                    <dd>
                      {level ? (
                        <>
                          <level.Icon size={12} aria-hidden="true" />
                          <span>
                            <strong>{level.text}</strong>
                            {assessment?.note && ` · ${assessment.note}`}
                          </span>
                        </>
                      ) : (
                        <span>Not assessed</span>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
            {((option.choiceId && caps.decide) || (option.shelterId && caps.focusMap)) && (
              <div className="genui-block__actions">
                {option.choiceId && caps.decide && (
                  <ChooseButton choiceId={option.choiceId} bindings={bindings} dispatch={dispatch} />
                )}
                {option.shelterId && caps.focusMap && (
                  <MapButton focus={{ kind: 'shelter', shelterId: option.shelterId }} bindings={bindings} dispatch={dispatch} />
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
