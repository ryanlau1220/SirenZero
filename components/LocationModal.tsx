'use client';

import { useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { CURATED_LOCATIONS } from '@/lib/geospatial/presets';
import type { GeoEnvironment } from '@/lib/geospatial/types';
import ThinkingOrb from './ThinkingOrb';

interface SearchResultItem {
  id: string;
  name: string;
  region: string;
  country: string;
  displayName: string;
  lat: number;
  lon: number;
}

interface LocationModalProps {
  open: boolean;
  currentLocationId: string;
  onClose: () => void;
  onSelectEnvironment: (env: GeoEnvironment) => void;
}

export default function LocationModal({
  open,
  currentLocationId,
  onClose,
  onSelectEnvironment,
}: LocationModalProps) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [reconstructingId, setReconstructingId] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  if (!open) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError('Enter at least 2 characters (e.g. Shah Alam, Petaling Jaya, George Town).');
      return;
    }

    setError(null);
    setSearching(true);
    setHasSearched(true);
    try {
      const res = await fetch(`/api/geospatial?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not search this location.');
        setResults([]);
      } else {
        setResults(data.results || []);
      }
    } catch {
      setError('Network error reaching OpenStreetMap search.');
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleReconstructLive = async (item: SearchResultItem) => {
    setError(null);
    setReconstructingId(item.id);
    try {
      const res = await fetch('/api/geospatial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: item.lat,
          lon: item.lon,
          name: item.name,
          region: item.region,
          country: item.country,
          radiusMeters: 260,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.environment) {
        setError(data.error || 'Could not reconstruct 3D surroundings for this location.');
        return;
      }
      onSelectEnvironment(data.environment);
      onClose();
    } catch {
      setError('Network timeout while fetching OpenStreetMap building footprints.');
    } finally {
      setReconstructingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-modal-title"
    >
      <div className="location-modal w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2
              id="location-modal-title"
              className="text-base font-semibold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Reconstruct Real-World Environment
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Search for a neighbourhood to illustrate its mapped buildings, roads and waterways. Map data may not be current; shelters are simulated and unverified.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Live OpenStreetMap Search Form */}
          <form onSubmit={handleSearch} className="space-y-2">
            <label htmlFor="location-search-input" className="block text-xs font-medium text-slate-700">
              Search a neighbourhood or town (OpenStreetMap reconstruction)
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="location-search-input"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. George Town Penang, Subang Jaya, Kajang..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-slate-900 placeholder:text-slate-400"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                {searching ? 'Searching...' : 'Search'}
              </button>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {error}
            </div>
          )}
          {(searching || reconstructingId) && <ThinkingOrb compact label={searching ? 'Searching the map' : 'Reconstructing your neighbourhood'} detail={searching ? 'Finding places in OpenStreetMap.' : 'Gathering buildings, roads and waterways.'} />}

          {/* Live Search Hits */}
          {hasSearched && !searching && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500">
                Search results ({results.length})
              </div>
              {results.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No matching locations found. Try adding a city or state name.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {results.map((hit) => {
                    const busy = reconstructingId === hit.id;
                    return (
                      <div
                        key={hit.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900 truncate">
                            {hit.name}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {hit.displayName}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={reconstructingId !== null}
                          onClick={() => handleReconstructLive(hit)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {busy ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              <span>Building 3D...</span>
                            </>
                          ) : (
                            <span>Reconstruct 3D</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Curated Malaysian Flood-Prone Presets */}
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-slate-500">
              Malaysian Preparedness Case Studies (Instant 3D)
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {CURATED_LOCATIONS.map((loc) => {
                const isActive = loc.id === currentLocationId;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => {
                      onSelectEnvironment(loc);
                      onClose();
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                      isActive ? 'bg-emerald-50/70' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <MapPin
                          className={`w-4 h-4 shrink-0 ${
                            isActive ? 'text-emerald-600' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="text-sm font-semibold text-slate-900">
                          {loc.name}
                        </span>
                        <span className="text-xs text-slate-500">· {loc.region}</span>
                      </div>
                      <p className="text-xs text-slate-600 pl-6 leading-relaxed">
                        {loc.summary}
                      </p>
                      <div className="text-[11px] font-mono text-slate-500 pl-6 tabular-nums">
                        {loc.buildings.length} illustrative buildings · {loc.roads.length} roads · {loc.reliefCentres.length} simulated shelters
                      </div>
                    </div>
                    <span className="text-xs font-medium text-emerald-700 shrink-0 mt-0.5">
                      {isActive ? 'Loaded' : 'Load'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
