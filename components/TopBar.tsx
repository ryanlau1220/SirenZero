'use client';

import Image from 'next/image';

interface TopBarProps {
  rehearsalOpen: boolean;
  onOpenLocation: () => void;
  onFocusSimulation: () => void;
  onFocusShelters: () => void;
  onOpenAbout: () => void;
  onToggleRehearsal: () => void;
}

export default function TopBar({
  rehearsalOpen,
  onOpenLocation,
  onFocusSimulation,
  onFocusShelters,
  onOpenAbout,
  onToggleRehearsal,
}: TopBarProps) {
  return (
    <header className="siren-topbar relative z-30 h-14 px-4 sm:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 sm:gap-8 shrink-0">
      {/* Zone 1: Single-element display wordmark */}
      <a
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          onFocusSimulation();
        }}
        className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        <Image src="/siren-logo.png" alt="" width={32} height={32} className="brand-logo" priority /><span>Siren<span className="brand-zero">Zero</span></span>
      </a>

      {/* Zone 2: 4 clean single-line navigation controls */}
      <nav
        aria-label="Primary"
        className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
      >
        <button
          type="button"
          onClick={onOpenLocation}
          className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-sm"
        >
          Environment
        </button>
        <button
          type="button"
          onClick={onFocusSimulation}
          className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-sm"
        >
          Simulation
        </button>
        <button
          type="button"
          onClick={onFocusShelters}
          className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-sm"
        >
          Simulated Shelters
        </button>
        <button
          type="button"
          onClick={onOpenAbout}
          className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded-sm"
        >
          About
        </button>
      </nav>

      {/* Zone 3: Single primary CTA */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onToggleRehearsal}
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 ${
            rehearsalOpen
              ? 'bg-slate-900 text-white hover:bg-slate-800'
              : 'bg-emerald-600 text-white hover:bg-emerald-700'
          }`}
        >
          {rehearsalOpen ? 'Close Rehearsal' : 'Start Rehearsal'} <span aria-hidden="true">↗</span>
        </button>
      </div>
    </header>
  );
}
