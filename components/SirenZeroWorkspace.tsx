'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AboutModal from './AboutModal';
import BottomControlDock from './BottomControlDock';
import LocationModal from './LocationModal';
import RehearsalDrawer from './RehearsalDrawer';
import ShelterInspector from './ShelterInspector';
import TopBar from './TopBar';
import Viewport3D from './Viewport3D';
import type { MapFocus } from '@/lib/genui/catalog';
import { CURATED_LOCATIONS } from '@/lib/geospatial/presets';
import { evaluateAllReliefRoutes } from '@/lib/geospatial/routing';
import type {
  CameraPreset,
  DisasterScenarioType,
  DisasterState,
  GeoEnvironment,
  SceneDirective,
} from '@/lib/geospatial/types';
import {
  applySceneDirective,
  countExposedBuildings,
  createInitialDisasterState,
} from '@/lib/rehearsal/engine';

export default function SirenZeroWorkspace() {
  const [environment, setEnvironment] = useState<GeoEnvironment>(CURATED_LOCATIONS[0]);
  const [disasterState, setDisasterState] = useState<DisasterState>(() =>
    createInitialDisasterState(CURATED_LOCATIONS[0], 'calm')
  );
  const [selectedShelterId, setSelectedShelterId] = useState<string | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset['id']>('overview');
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [focusPoint, setFocusPoint] = useState<{ x: number; z: number } | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  const [rehearsalOpen, setRehearsalOpen] = useState(false);

  // Keyboard shortcut H to toggle Zen / hide controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        setLocationModalOpen(false);
        setAboutModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const allRoutes = useMemo(
    () => evaluateAllReliefRoutes(environment, disasterState),
    [environment, disasterState]
  );

  const exposure = useMemo(
    () => countExposedBuildings(environment, disasterState.floodDepth),
    [environment, disasterState.floodDepth]
  );

  const selectedShelter = useMemo(() => {
    if (!selectedShelterId) return null;
    return environment.reliefCentres.find((s) => s.id === selectedShelterId) ?? null;
  }, [environment, selectedShelterId]);

  const activeRoute = useMemo(() => {
    const targetId = selectedShelterId || disasterState.highlightedShelterId;
    if (!targetId) return allRoutes[0] ?? null;
    return allRoutes.find((r) => r.shelterId === targetId) ?? allRoutes[0] ?? null;
  }, [allRoutes, selectedShelterId, disasterState.highlightedShelterId]);

  const handleSelectEnvironment = useCallback((nextEnv: GeoEnvironment) => {
    setEnvironment(nextEnv);
    setDisasterState(createInitialDisasterState(nextEnv, 'calm'));
    setSelectedShelterId(null);
    setCameraPreset('overview');
    setCameraTrigger((n) => n + 1);
  }, []);

  const handleSelectScenario = useCallback(
    (scenario: DisasterScenarioType) => {
      setDisasterState(createInitialDisasterState(environment, scenario));
    },
    [environment]
  );

  const handleChangeFloodDepth = useCallback((depth: number) => {
    setDisasterState((prev) => ({
      ...prev,
      floodDepth: depth,
      rainIntensity: depth > 0.2 ? Math.min(1, 0.3 + depth * 0.35) : 0,
      scenario:
        depth < 0.05 && prev.blockedRoadIds.length === 0
          ? 'calm'
          : depth >= 1.35 && prev.blockedRoadIds.length > 0
          ? 'monsoon_surge'
          : depth >= 0.45
          ? 'flash_flood'
          : prev.scenario,
    }));
  }, []);

  const handleTogglePrimaryBlockage = useCallback(() => {
    setDisasterState((prev) => {
      if (prev.blockages.length > 0) {
        return {
          ...prev,
          blockedRoadIds: [],
          blockages: [],
          scenario: prev.floodDepth >= 0.45 ? 'flash_flood' : 'calm',
        };
      }
      const primaryRoad =
        environment.roads.find((r) => r.roadClass === 'primary') ?? environment.roads[0];
      if (!primaryRoad || primaryRoad.points.length === 0) return prev;
      const mid = primaryRoad.points[Math.floor(primaryRoad.points.length / 2)];
      return {
        ...prev,
        blockedRoadIds: [primaryRoad.id],
        blockages: [
          {
            id: `blk-manual-${primaryRoad.id}`,
            roadId: primaryRoad.id,
            roadName: primaryRoad.name,
            position: { x: mid.x, z: mid.z },
            reason: 'Simulated arterial road disruption',
          },
        ],
        trafficDensity: Math.max(prev.trafficDensity, 1.3),
        scenario: prev.floodDepth >= 1.0 ? 'monsoon_surge' : 'road_blockage',
      };
    });
  }, [environment]);

  const handleResetSimulation = useCallback(() => {
    setDisasterState(createInitialDisasterState(environment, 'calm'));
  }, [environment]);

  const handleSelectShelter = useCallback(
    (shelterId: string) => {
      setSelectedShelterId(shelterId);
      setDisasterState((prev) => ({
        ...prev,
        highlightedShelterId: shelterId,
      }));
      const found = environment.reliefCentres.find((s) => s.id === shelterId);
      if (found) {
        setFocusPoint({ x: found.position.x, z: found.position.z });
      }
    },
    [environment]
  );

  const handleSelectHome = useCallback(() => {
    setFocusPoint({ x: environment.homePoint.x, z: environment.homePoint.z });
  }, [environment]);

  const handleFocusShelters = useCallback(() => {
    const target =
      environment.reliefCentres.find((s) => s.id === selectedShelterId) ??
      environment.reliefCentres[0];
    if (target) {
      handleSelectShelter(target.id);
    }
    setCameraPreset('shelters');
    setCameraTrigger((n) => n + 1);
  }, [environment, selectedShelterId, handleSelectShelter]);

  const handleApplyDirective = useCallback(
    (directive: SceneDirective) => {
      setDisasterState((prev) => applySceneDirective(prev, environment, directive));
      const road = directive.blockRoadName
        ? environment.roads.find((r) => r.name.toLowerCase() === directive.blockRoadName!.toLowerCase())
        : undefined;
      if (road?.points.length) {
        const point = road.points[Math.floor(road.points.length / 2)];
        setFocusPoint({ x: point.x, z: point.z });
      }
      if (directive.highlightShelterId) {
        const found = environment.reliefCentres.find(
          (s) =>
            s.id === directive.highlightShelterId ||
            s.name.toLowerCase().includes(directive.highlightShelterId!.toLowerCase())
        );
        if (found) {
          setSelectedShelterId(found.id);
        }
      }
    },
    [environment]
  );

  // Permitted scene updates from generative UI. They move the camera or select a shelter
  // route; water, rain and road blockages change only through validated scene directives.
  const handleSceneFocus = useCallback(
    (focus: MapFocus) => {
      if (focus.kind === 'shelter') {
        if (!environment.reliefCentres.some((s) => s.id === focus.shelterId)) return;
        handleSelectShelter(focus.shelterId);
      } else if (focus.kind === 'road') {
        const road = environment.roads.find((r) => r.name.toLowerCase() === focus.roadName.toLowerCase());
        if (!road?.points.length) return;
        const point = road.points[Math.floor(road.points.length / 2)];
        setFocusPoint({ x: point.x, z: point.z });
      } else if (focus.kind === 'home') {
        handleSelectHome();
      } else {
        setCameraPreset(focus.kind === 'river' ? 'floodzone' : 'overview');
        setCameraTrigger((n) => n + 1);
      }
      // The drawer covers the map on small screens, so reveal the scene that just moved.
      if (window.matchMedia('(max-width: 639px)').matches) setRehearsalOpen(false);
    },
    [environment, handleSelectShelter, handleSelectHome]
  );

  return (
    <div
      className="siren-workspace h-screen w-screen flex flex-col overflow-hidden bg-[#F6F9FC]"
      data-location-id={environment.id}
      data-scenario={disasterState.scenario}
      data-flood-depth={disasterState.floodDepth.toFixed(2)}
    >
      <TopBar
        rehearsalOpen={rehearsalOpen}
        onOpenLocation={() => setLocationModalOpen(true)}
        onFocusSimulation={() => {
          setDockCollapsed(false);
          setCameraPreset('overview');
          setCameraTrigger((n) => n + 1);
        }}
        onFocusShelters={handleFocusShelters}
        onOpenAbout={() => setAboutModalOpen(true)}
        onToggleRehearsal={() => setRehearsalOpen((prev) => !prev)}
      />

      <main className="relative flex-1 min-h-0 w-full overflow-hidden">
        <Viewport3D
          environment={environment}
          disasterState={disasterState}
          activeRoute={activeRoute}
          cameraPreset={cameraPreset}
          cameraTrigger={cameraTrigger}
          focusPoint={focusPoint}
          onSelectShelter={handleSelectShelter}
          onSelectHome={handleSelectHome}
        />

        <ShelterInspector
          environment={environment}
          disasterState={disasterState}
          exposedBuildings={exposure.exposedBuildings}
          floodedRoads={exposure.floodedRoads}
          selectedShelter={selectedShelter}
          activeRoute={activeRoute}
          allRoutes={allRoutes}
          onSelectShelter={handleSelectShelter}
          onClearSelection={() => setSelectedShelterId(null)}
        />

        <BottomControlDock
          environment={environment}
          disasterState={disasterState}
          cameraPreset={cameraPreset}
          collapsed={dockCollapsed}
          rehearsalOpen={rehearsalOpen}
          onToggleCollapse={() => setDockCollapsed((prev) => !prev)}
          onOpenLocation={() => setLocationModalOpen(true)}
          onSelectScenario={handleSelectScenario}
          onChangeFloodDepth={handleChangeFloodDepth}
          onTogglePrimaryBlockage={handleTogglePrimaryBlockage}
          onResetSimulation={handleResetSimulation}
          onSelectCamera={(preset) => {
            setCameraPreset(preset);
            setCameraTrigger((n) => n + 1);
          }}
        />

        <RehearsalDrawer
          open={rehearsalOpen}
          environment={environment}
          disasterState={disasterState}
          exposedBuildings={exposure.exposedBuildings}
          floodedRoads={exposure.floodedRoads}
          allRoutes={allRoutes}
          onClose={() => setRehearsalOpen(false)}
          onApplyDirective={handleApplyDirective}
          onResetScene={handleResetSimulation}
          onFocusScene={handleSceneFocus}
        />

        {!rehearsalOpen && (
          <div className="workspace-intro hidden md:block fixed top-[72px] right-4 z-10 max-w-[300px] px-4 py-3 rounded-xl bg-white/95 border border-slate-200 shadow-sm">
            <p className="workspace-intro__eyebrow">PREPAREDNESS / STARTS HERE</p>
            <p className="workspace-intro__title">Before the alarm,<br /><em>there is a plan.</em></p>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">Make decisions in a hypothetical flood and discover how to prepare your household.</p>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">Simulation only. Shelters and routes are not verified.</p>
          </div>
        )}
      </main>

      <LocationModal
        open={locationModalOpen}
        currentLocationId={environment.id}
        onClose={() => setLocationModalOpen(false)}
        onSelectEnvironment={handleSelectEnvironment}
      />

      <AboutModal
        open={aboutModalOpen}
        onClose={() => setAboutModalOpen(false)}
      />
    </div>
  );
}
