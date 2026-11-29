'use client';

import {
  ChevronDown,
  ChevronUp,
  Compass,
  MapPin,
  OctagonAlert,
  RotateCcw,
} from 'lucide-react';
import type {
  CameraPreset,
  DisasterScenarioType,
  DisasterState,
  GeoEnvironment,
} from '@/lib/geospatial/types';

interface BottomControlDockProps {
  environment: GeoEnvironment;
  disasterState: DisasterState;
  cameraPreset: CameraPreset['id'];
  collapsed: boolean;
  rehearsalOpen: boolean;
  onToggleCollapse: () => void;
  onOpenLocation: () => void;
  onSelectScenario: (scenario: DisasterScenarioType) => void;
  onChangeFloodDepth: (depth: number) => void;
  onTogglePrimaryBlockage: () => void;
  onResetSimulation: () => void;
  onSelectCamera: (preset: CameraPreset['id']) => void;
}

const SCENARIOS: Array<{ id: DisasterScenarioType; label: string }> = [
  { id: 'calm', label: 'Calm' },
  { id: 'flash_flood', label: 'Flash Flood' },
  { id: 'road_blockage', label: 'Road Blockage' },
  { id: 'monsoon_surge', label: 'Monsoon Surge' },
];

const CAMERA_VIEWS: CameraPreset[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'street', label: 'Street' },
  { id: 'shelters', label: 'Shelters' },
  { id: 'floodzone', label: 'River' },
];

export default function BottomControlDock({
  environment,
  disasterState,
  cameraPreset,
  collapsed,
  rehearsalOpen,
  onToggleCollapse,
  onOpenLocation,
  onSelectScenario,
  onChangeFloodDepth,
  onTogglePrimaryBlockage,
  onResetSimulation,
  onSelectCamera,
}: BottomControlDockProps) {
  const hasBlockage = disasterState.blockages.length > 0;

  return (
    <div
      className={`fixed bottom-4 z-20 transition-all duration-200 pointer-events-none ${
        rehearsalOpen
          ? 'left-6 right-6 lg:left-16 lg:right-[444px]'
          : 'left-1/2 -translate-x-1/2 w-[min(920px,calc(100vw-32px))]'
      }`}
    >
      <div className="flex flex-col items-center">
        {/* Collapse / Expand Handle */}
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-slate-200 rounded-md shadow-xs text-xs font-medium text-slate-600 hover:text-slate-900 hover:border-slate-300 transition-colors cursor-pointer whitespace-nowrap"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        {/* Main Horizontal Control Dock (Solid surface, zero backdrop-filter over WebGL) */}
        {!collapsed && (
          <div
            className="siren-control-dock pointer-events-auto w-full bg-white border border-slate-200 rounded-xl shadow-lg px-4 py-3 space-y-2.5"
            data-testid="bottom-control-dock"
          >
            {/* Row 1: Location Switcher | Scenario Tabs | Camera Presets */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Location button */}
              <button
                type="button"
                onClick={onOpenLocation}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-sm font-medium text-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0 max-w-[230px]"
              >
                <MapPin className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span className="truncate">{environment.name}</span>
              </button>

              {/* Disaster Scenario Segmented Control */}
              <div
                role="group"
                aria-label="Disaster scenario"
                className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full"
              >
                {SCENARIOS.map((item) => {
                  const active = disasterState.scenario === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectScenario(item.id)}
                      aria-pressed={active}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {/* Camera Presets */}
              <div
                role="group"
                aria-label="Camera views"
                className="hidden sm:flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
              >
                <Compass className="w-3.5 h-3.5 text-slate-500 ml-1.5 mr-0.5 shrink-0" aria-hidden="true" />
                {CAMERA_VIEWS.map((view) => {
                  const active = cameraPreset === view.id;
                  return (
                    <button
                      key={view.id}
                      type="button"
                      onClick={() => onSelectCamera(view.id)}
                      aria-pressed={active}
                      className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {view.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 2: Flood Depth Slider | Blockage Toggle | Reset | Legend */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-3 flex-1 min-w-[220px]">
                <label
                  htmlFor="flood-depth-slider"
                  className="text-xs font-medium text-slate-600 whitespace-nowrap"
                >
                  Flood depth
                </label>
                <input
                  id="flood-depth-slider"
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.05}
                  value={disasterState.floodDepth}
                  onChange={(e) => onChangeFloodDepth(parseFloat(e.target.value))}
                  className="siren-range flex-1 max-w-[200px]"
                />
                <span className="font-mono text-xs font-medium text-slate-900 tabular-nums w-12">
                  {disasterState.floodDepth.toFixed(2)}m
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onTogglePrimaryBlockage}
                  aria-pressed={hasBlockage}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    hasBlockage
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <OctagonAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{hasBlockage ? 'Clear Blockages' : 'Block Arterial Road'}</span>
                </button>

                <button
                  type="button"
                  onClick={onResetSimulation}
                  aria-label="Reset simulation to calm state"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </div>

              {/* Clean unboxed legend */}
              <div className="hidden lg:flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" aria-hidden="true" />
                  Simulated shelter
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-fuchsia-500 inline-block" aria-hidden="true" />
                  Traffic
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" aria-hidden="true" />
                  Waterway
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
