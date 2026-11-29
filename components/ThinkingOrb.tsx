'use client';

type ThinkingOrbProps = {
  label: string;
  detail?: string;
  compact?: boolean;
};

// A dotted globe that moves while real work is pending; it does not imply progress.
export default function ThinkingOrb({ label, detail, compact = false }: ThinkingOrbProps) {
  const dots = Array.from({ length: 9 }, (_, row) => {
    const latitude = ((row + 1) / 10 - 0.5) * Math.PI;
    const count = Math.round(5 + Math.cos(latitude) * 9);
    return Array.from({ length: count }, (_, column) => {
      const longitude = (column / count) * Math.PI * 2;
      const x = 50 + Math.cos(latitude) * Math.sin(longitude) * 35;
      const y = 50 + Math.sin(latitude) * 35;
      const depth = (Math.cos(longitude) + 1) / 2;
      return { x, y, depth, id: `${row}-${column}` };
    });
  }).flat();

  return (
    <div className={`thinking-state ${compact ? 'thinking-state--compact' : ''}`} role="status" aria-live="polite">
      <svg className="thinking-orb" viewBox="0 0 100 100" aria-hidden="true">
        <circle className="thinking-orb__halo" cx="50" cy="50" r="43" />
        <g className="thinking-orb__dots">
          {dots.map((dot) => (
            <circle key={dot.id} cx={dot.x} cy={dot.y} r={0.8 + dot.depth * 0.65} opacity={0.5 + dot.depth * 0.5} />
          ))}
        </g>
      </svg>
      <div className="thinking-state__copy">
        <span className="thinking-state__eyebrow">SIRENZERO / IN PROGRESS</span>
        <strong>{label}</strong>
        {detail && <span>{detail}</span>}
      </div>
    </div>
  );
}
