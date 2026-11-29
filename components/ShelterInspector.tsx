'use client';

import { AlertTriangle, CheckCircle2, Navigation, X } from 'lucide-react';
import type {
  DisasterState,
  GeoEnvironment,
  ReliefCentre,
  RouteEvaluation,
} from '@/lib/geospatial/types';

interface ShelterInspectorProps {
  environment: GeoEnvironment;
  disasterState: DisasterState;
  exposedBuildings: number;
  floodedRoads: number;
  selectedShelter: ReliefCentre | null;
  activeRoute: RouteEvaluation | null;
  allRoutes: RouteEvaluation[];
  onSelectShelter: (shelterId: string) => void;
  onClearSelection: () => void;
}

export default function ShelterInspector({
  environment,
  disasterState,
  exposedBuildings,
  floodedRoads,
  selectedShelter,
  activeRoute,
  allRoutes,
  onSelectShelter,
  onClearSelection,
}: ShelterInspectorProps) {
  return (
    <div className="fixed top-[72px] left-4 z-20 flex flex-col gap-2.5 max-w-[330px] pointer-events-none">
      {/* Compact Location Context Header (unboxed metadata, no pills, no pulsing dots) */}
      <div className="location-context pointer-events-auto bg-white/95 border border-slate-200 rounded-xl shadow-xs px-4 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <h1
            className="text-base font-semibold text-slate-900 leading-tight truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {environment.name}
          </h1>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
            {environment.center.lat.toFixed(3)}°N, {environment.center.lon.toFixed(3)}°E
          </span>
        </div>

        <p className="text-xs text-slate-500 mt-0.5">
          {environment.region} · Rehearse a flood, then prepare your household.
        </p>

        {/* Unboxed inline geospatial metrics */}
        <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 font-mono tabular-nums">
          <span>{environment.buildings.length} buildings</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>
            {environment.reliefCentres.length > 0
              ? `${environment.reliefCentres.length} simulated shelters`
              : 'No mapped public buildings to use as shelters'}
          </span>
          {disasterState.floodDepth > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-sky-700 font-medium">
                {exposedBuildings} at risk
              </span>
            </>
          )}
          {floodedRoads > 0 && (
            <>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-amber-700 font-medium">
                {floodedRoads} flooded roads
              </span>
            </>
          )}
        </div>
      </div>

      {/* Selected Relief Centre Inspection Card */}
      {selectedShelter && activeRoute && (
        <div
          className="pointer-events-auto bg-white border border-slate-200 rounded-xl shadow-sm px-4 py-3 space-y-2.5"
          data-testid="shelter-inspector-card"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs text-emerald-700 font-medium">
                Simulated shelter · not verified
              </div>
              <h2 className="text-sm font-semibold text-slate-900 leading-snug">
                {selectedShelter.name}
              </h2>
              <p className="text-[11px] text-slate-500 leading-snug">{selectedShelter.shelterType}</p>
            </div>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Close shelter inspector"
              className="p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="text-xs border-y border-slate-100 py-2">
            <div>
              <div className="text-slate-500">Simulated route distance</div>
              <div className="font-mono font-medium text-slate-900 tabular-nums">
                {activeRoute.distanceMeters === null ? 'No road path' : `${activeRoute.distanceMeters}m`}
              </div>
            </div>
            <p className="text-slate-500 mt-1">
              Location, availability and route are not verified for emergencies. Elevation is estimated
              {environment.terrain.method === 'flat-default'
                ? ' as flat because no waterways are mapped.'
                : ' from distance to mapped waterways, not measured.'}
            </p>
          </div>

          {/* Explicit status with icon + text (never hue-only) */}
          <div className="flex items-start gap-2 text-xs">
            {activeRoute.compromised ? (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-semibold text-amber-800">
                    {activeRoute.status === 'disrupted' ? 'Route disrupted: ' : 'No simulated route: '}
                  </span>
                  <span className="text-slate-600">
                    {activeRoute.warningReason || 'Hazard along primary corridor.'}
                  </span>
                </div>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-semibold text-emerald-800">No simulated disruption: </span>
                  <span className="text-slate-600">
                    Actual route conditions are unknown.
                  </span>
                </div>
              </>
            )}
          </div>

          {/* Quick switch between neighbourhood relief centres */}
          {allRoutes.length > 1 && (
            <div className="pt-1 flex flex-wrap items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              {allRoutes.map((route) => {
                const isCurrent = route.shelterId === selectedShelter.id;
                return (
                  <button
                    key={route.shelterId}
                    type="button"
                    onClick={() => onSelectShelter(route.shelterId)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isCurrent
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {route.shelterName}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
