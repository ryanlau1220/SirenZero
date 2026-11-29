import type { InteractiveChecklistSpec } from '@/lib/genui/catalog';
import type { GenUIViewProps } from './types';

export default function InteractiveChecklistView({
  spec,
  headingId,
  caps,
  dispatch,
  value,
  onValueChange,
}: GenUIViewProps<InteractiveChecklistSpec>) {
  const ticked = new Set(value);
  const tickedCount = spec.items.filter((item) => ticked.has(item.id)).length;
  const toggle = (itemId: string, on: boolean) =>
    onValueChange(spec.items.filter((item) => (item.id === itemId ? on : ticked.has(item.id))).map((item) => item.id));

  return (
    <div className="genui-checklist">
      <ul role="list">
        {spec.items.map((item) => {
          const labelId = `${headingId}-${item.id}-label`;
          const detailId = `${headingId}-${item.id}-detail`;
          return (
            <li key={item.id}>
              <label className="genui-checklist__item">
                <input
                  type="checkbox"
                  checked={ticked.has(item.id)}
                  disabled={caps.preview}
                  onChange={(event) => toggle(item.id, event.target.checked)}
                  aria-labelledby={labelId}
                  aria-describedby={item.detail ? detailId : undefined}
                  className="w-4 h-4 accent-emerald-600 shrink-0"
                />
                <span>
                  <span id={labelId} className="genui-checklist__label">{item.label}</span>
                  {item.detail && <span id={detailId} className="genui-checklist__detail">{item.detail}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="genui-checklist__footer">
        <span className="genui-checklist__count">
          {tickedCount} of {spec.items.length} ticked
        </span>
        {spec.allowSubmit && caps.decide && (
          <button
            type="button"
            className="genui-action genui-action--primary"
            disabled={tickedCount === 0}
            onClick={() => dispatch({ type: 'submit_checklist', itemIds: spec.items.filter((item) => ticked.has(item.id)).map((item) => item.id) })}
          >
            Use ticked items as my decision
          </button>
        )}
      </div>
    </div>
  );
}
