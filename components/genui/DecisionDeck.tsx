'use client';

import { useId } from 'react';
import {
  Accessibility,
  BatteryCharging,
  CircleCheck,
  Package,
  Radio,
  Route,
  Timer,
  TriangleAlert,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import type { DecisionCard, DecisionCardsSpec, DecisionFactor, GenUISource } from '@/lib/genui/catalog';
import type { RehearsalChoice } from '@/lib/geospatial/types';

const FACTORS: Record<DecisionFactor, { text: string; Icon: LucideIcon }> = {
  time_critical: { text: 'Time-critical', Icon: Timer },
  water_exposure: { text: 'Water exposure', Icon: Waves },
  route_dependent: { text: 'Depends on route', Icon: Route },
  mobility_support: { text: 'Mobility support', Icon: Accessibility },
  power_comms: { text: 'Power & comms', Icon: BatteryCharging },
  supplies: { text: 'Supplies', Icon: Package },
  stay_informed: { text: 'Stay informed', Icon: Radio },
};

function CardDetail({ card }: { card: DecisionCard }) {
  return (
    <span className="decision-card">
      {card.gains && (
        <span className="decision-card__row" data-kind="gains">
          <CircleCheck size={13} aria-hidden="true" />
          <span>
            <strong>May help:</strong> {card.gains}
          </span>
        </span>
      )}
      {card.risks && (
        <span className="decision-card__row" data-kind="risks">
          <TriangleAlert size={13} aria-hidden="true" />
          <span>
            <strong>Watch for:</strong> {card.risks}
          </span>
        </span>
      )}
      {card.factors.length > 0 && (
        <span className="decision-card__factors">
          {card.factors.map((factor) => {
            const { text, Icon } = FACTORS[factor];
            return (
              <span key={factor} className="genui-chip">
                <Icon size={11} aria-hidden="true" />
                {text}
              </span>
            );
          })}
        </span>
      )}
    </span>
  );
}

interface DecisionDeckProps {
  choices: readonly RehearsalChoice[];
  /** Validated DecisionCards for these choices, if the guide composed them. */
  cards: DecisionCardsSpec | null;
  source: GenUISource;
  onChoose: (choice: RehearsalChoice, viaCard: boolean) => void;
}

/** The turn's listed choices, enriched with DecisionCards when they are available. */
export default function DecisionDeck({ choices, cards, source, onChoose }: DecisionDeckProps) {
  const baseId = useId();
  const byChoice = new Map((cards?.cards ?? []).map((card) => [card.choiceId, card]));
  return (
    <div className="space-y-2 pt-2 border-t border-slate-100">
      <div className="text-xs font-medium text-slate-500">Choose your response or type your own action:</div>
      {byChoice.size > 0 && (
        <p className="decision-deck__note">
          {source === 'ai' ? 'AI-COMPOSED TRADE-OFFS · HYPOTHETICAL' : 'PREWRITTEN TRADE-OFFS'}
        </p>
      )}
      {choices.map((choice, index) => {
        const card = byChoice.get(choice.id);
        const labelId = `${baseId}-${index}-label`;
        const detailId = `${baseId}-${index}-detail`;
        return (
          <button
            key={choice.id}
            type="button"
            onClick={() => onChoose(choice, Boolean(card))}
            aria-labelledby={labelId}
            aria-describedby={detailId}
            className="w-full text-left p-3 rounded-lg border border-slate-200 hover:border-emerald-600 hover:bg-emerald-50/40 transition-colors cursor-pointer space-y-0.5"
          >
            <span id={labelId} className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <span className="choice-number" aria-hidden="true">0{index + 1}</span>
              {choice.label}
            </span>
            <span id={detailId} className="block">
              {choice.detail && <span className="block text-xs text-slate-500">{choice.detail}</span>}
              {card && <CardDetail card={card} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
