import { MapPin, OctagonAlert, TriangleAlert } from 'lucide-react';
import type { GenUIAction, MapFocus, Tone } from '@/lib/genui/catalog';
import type { GenUIBindings } from './types';

export function choiceNumber(bindings: GenUIBindings, choiceId: string): string {
  const index = bindings.choices.findIndex((choice) => choice.id === choiceId);
  return index >= 0 ? String(index + 1).padStart(2, '0') : '';
}

/** Submits one of this turn's listed choices; the drawer validates it again on dispatch. */
export function ChooseButton({
  choiceId,
  bindings,
  dispatch,
}: {
  choiceId: string;
  bindings: GenUIBindings;
  dispatch: (action: GenUIAction) => void;
}) {
  const number = choiceNumber(bindings, choiceId);
  const choice = bindings.choices.find((item) => item.id === choiceId);
  if (!number || !choice) return null;
  const label = `Choose option ${number}`;
  return (
    <button
      type="button"
      className="genui-action genui-action--primary"
      aria-label={`${label}: ${choice.label}`}
      onClick={() => dispatch({ type: 'submit_choice', choiceId })}
    >
      {label}
    </button>
  );
}

/** Marks which listed choice an item corresponds to when choosing is not available. */
export function ChoiceTag({ choiceId, bindings }: { choiceId: string; bindings: GenUIBindings }) {
  const number = choiceNumber(bindings, choiceId);
  return number ? <span className="genui-tag">Option {number}</span> : null;
}

export function focusTarget(focus: MapFocus, shelterNames: Readonly<Record<string, string>>): string {
  if (focus.kind === 'shelter') return shelterNames[focus.shelterId] ?? 'simulated shelter';
  if (focus.kind === 'road') return focus.roadName;
  if (focus.kind === 'home') return 'your starting point';
  if (focus.kind === 'river') return 'the waterway';
  return 'the whole neighbourhood';
}

/** Requests a permitted scene update: it moves the camera or selects a shelter route only. */
export function MapButton({
  focus,
  bindings,
  dispatch,
}: {
  focus: MapFocus;
  bindings: GenUIBindings;
  dispatch: (action: GenUIAction) => void;
}) {
  return (
    <button
      type="button"
      className="genui-action"
      aria-label={`Show on map: ${focusTarget(focus, bindings.shelterNames)}`}
      onClick={() => dispatch({ type: 'map_focus', focus })}
    >
      <MapPin size={13} aria-hidden="true" />
      Show on map
    </button>
  );
}

export function ToneChip({ tone }: { tone: Tone }) {
  if (tone === 'neutral') return null;
  const Icon = tone === 'critical' ? OctagonAlert : TriangleAlert;
  return (
    <span className="genui-chip" data-tone={tone}>
      <Icon size={11} aria-hidden="true" />
      {tone === 'critical' ? 'Critical' : 'Caution'}
    </span>
  );
}
