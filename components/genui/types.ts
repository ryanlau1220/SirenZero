import type { GenUIAction, GenUIComponent, GenUISource } from '@/lib/genui/catalog';
import type { SimulationSnapshot } from '@/lib/genui/metrics';
import type { RehearsalChoice } from '@/lib/geospatial/types';

/** Deterministic app state that components bind to. Nothing here comes from the model. */
export interface GenUIBindings {
  snapshot: SimulationSnapshot;
  /** Recorded decision text by turn number. */
  decisions: Readonly<Record<number, string>>;
  choices: readonly RehearsalChoice[];
  shelterNames: Readonly<Record<string, string>>;
}

export interface GenUICapabilities {
  /** Rehearsal decisions can be submitted (latest turn, no request pending). */
  decide: boolean;
  /** Permitted map updates (camera focus, shelter route selection) are available. */
  focusMap: boolean;
  /** The surface is still streaming; values and controls are not final. */
  preview: boolean;
}

export interface GenUIViewProps<T extends GenUIComponent> {
  spec: T;
  source: GenUISource;
  headingId: string;
  bindings: GenUIBindings;
  caps: GenUICapabilities;
  dispatch: (action: GenUIAction) => void;
  /** This component's slice of the surface data model (ticked checklist item ids). */
  value: readonly string[];
  onValueChange: (value: string[]) => void;
}
