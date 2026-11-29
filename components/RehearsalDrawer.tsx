'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardCopy,
  Info,
  RotateCcw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { resolveAction } from '@/lib/genui/actions';
import type {
  DecisionCardsSpec,
  GenUIAction,
  GenUIComponent,
  GenUISource,
  GenUISurface,
  MapFocus,
} from '@/lib/genui/catalog';
import { shelterDisplayName, type SimulationSnapshot } from '@/lib/genui/metrics';
import { normalizeChoices, parseSurface } from '@/lib/genui/validate';
import { sortPreparednessGaps } from '@/lib/rehearsal/engine';
import { createGuidedFallback } from '@/lib/rehearsal/guidedFallback';
import { MAX_DECISION_CHARS } from '@/lib/rehearsal/limits';
import { buildGenUIContext, majorRoadNames } from '@/lib/rehearsal/response';
import { readRehearsalStream } from '@/lib/rehearsal/stream';
import DecisionDeck from './genui/DecisionDeck';
import GenUISurfaceView from './genui/GenUISurface';
import { focusTarget } from './genui/parts';
import type { GenUIBindings } from './genui/types';
import ThinkingOrb from './ThinkingOrb';
import RehearsalVisual from './RehearsalVisual';
import type {
  AlertLevel,
  DecisionSource,
  DisasterState,
  GeoEnvironment,
  HouseholdProfile,
  RehearsalChoice,
  RehearsalReport,
  RehearsalTurn,
  RouteEvaluation,
  SceneDirective,
} from '@/lib/geospatial/types';

type RehearsalStep = {
  alertLevel?: AlertLevel;
  sirenTitle?: string;
  narrative: string;
  critique?: string;
  consequence?: string;
  choices?: RehearsalChoice[];
  sceneDirective?: SceneDirective;
  /** Wire-format surface; validated again here before it reaches state. */
  ui?: unknown;
};

type RehearsalReportResponse = Omit<RehearsalReport, 'ui'> & { ui?: unknown };

interface RehearsalDrawerProps {
  open: boolean;
  environment: GeoEnvironment;
  disasterState: DisasterState;
  exposedBuildings: number;
  floodedRoads: number;
  allRoutes: RouteEvaluation[];
  onClose: () => void;
  onApplyDirective: (directive: SceneDirective) => void;
  onResetScene: () => void;
  /** Permitted scene updates from generative UI: camera focus and shelter route selection. */
  onFocusScene: (focus: MapFocus) => void;
}

const SCENARIO_THEMES = [
  {
    id: 'monsoon_flash_flood',
    title: 'Rapid Monsoon Flash Flood',
    summary: 'Heavy continuous rain causes local drainage and river banks to overflow within 45 minutes.',
  },
  {
    id: 'road_disruption',
    title: 'Evacuation Bottleneck & Road Blockage',
    summary: 'Rising water and stalled vehicles block the main arterial exit while residents attempt to evacuate.',
  },
  {
    id: 'night_surge',
    title: 'Late-Night River Surge & Power Cut',
    summary: 'A simulated late-night warning brings rising water and low visibility.',
  },
];

const MAX_TURNS = 3;

function decisionCardsOf(surface: GenUISurface | undefined): DecisionCardsSpec | null {
  return surface?.components.find((c): c is DecisionCardsSpec => c.type === 'DecisionCards') ?? null;
}

function hasVisualAids(surface: GenUISurface | undefined): surface is GenUISurface {
  return Boolean(surface?.components.some((c) => c.type !== 'DecisionCards'));
}

function renderAlertIcon(level: AlertLevel | undefined) {
  if (level === 'Danger') {
    return <AlertOctagon className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />;
  }
  if (level === 'Warning') {
    return <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />;
  }
  return <Info className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />;
}

export default function RehearsalDrawer({
  open,
  environment,
  disasterState,
  exposedBuildings,
  floodedRoads,
  allRoutes,
  onClose,
  onApplyDirective,
  onResetScene,
  onFocusScene,
}: RehearsalDrawerProps) {
  const [phase, setPhase] = useState<'setup' | 'active' | 'report'>('setup');
  const [profile, setProfile] = useState<HouseholdProfile>({
    householdSize: 3,
    hasElderlyOrChildren: true,
    transportMode: 'car',
    hasEmergencyKit: false,
  });
  const [scenarioTheme, setScenarioTheme] = useState(SCENARIO_THEMES[0].title);
  const [turns, setTurns] = useState<RehearsalTurn[]>([]);
  const [customResponse, setCustomResponse] = useState('');
  const [report, setReport] = useState<RehearsalReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [streamPhase, setStreamPhase] = useState('Connecting to the rehearsal guide.');
  const [streamPreview, setStreamPreview] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [usedGuidedFallback, setUsedGuidedFallback] = useState(false);
  const [copied, setCopied] = useState(false);
  const [streamSurface, setStreamSurface] = useState<GenUIComponent[]>([]);
  // A2UI-style data model for rendered surfaces, kept here so it survives closing the drawer.
  const [surfaceData, setSurfaceData] = useState<Record<string, string[]>>({});
  const [mapStatus, setMapStatus] = useState('');
  const turnSeqRef = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [phase]);

  useEffect(() => {
    if (loading && bodyRef.current) {
      bodyRef.current.scrollTo({ top: bodyRef.current.scrollHeight, behavior: 'instant' });
    }
  }, [loading]);

  useEffect(() => {
    const body = bodyRef.current;
    if (loading && body && body.scrollHeight - body.scrollTop - body.clientHeight < 160) {
      body.scrollTop = body.scrollHeight;
    }
  }, [loading, streamPreview]);

  const shelterIds = useMemo(() => environment.reliefCentres.map((s) => s.id), [environment]);
  const roadNames = useMemo(() => majorRoadNames(environment), [environment]);
  const shelterNames = useMemo(
    () => Object.fromEntries(environment.reliefCentres.map((s) => [s.id, shelterDisplayName(s.name)])),
    [environment]
  );
  const snapshot = useMemo<SimulationSnapshot>(
    () => ({
      floodDepth: disasterState.floodDepth,
      rainIntensity: disasterState.rainIntensity,
      trafficDensity: disasterState.trafficDensity,
      blockedRoads: disasterState.blockages.length,
      exposedBuildings,
      floodedRoads,
      routes: allRoutes,
      highlightedShelterId: disasterState.highlightedShelterId,
    }),
    [disasterState, exposedBuildings, floodedRoads, allRoutes]
  );
  const decisions = useMemo(
    () => Object.fromEntries(turns.filter((t) => t.role === 'user').map((t) => [t.stepNumber, t.selectedChoiceLabel || t.narrative])),
    [turns]
  );
  const bindingsFor = (choices: readonly RehearsalChoice[] = []): GenUIBindings => ({ snapshot, decisions, choices, shelterNames });

  const surfaceFrom = (
    raw: unknown,
    source: GenUISource,
    phase: 'step' | 'report',
    history: RehearsalTurn[],
    choices: RehearsalChoice[] = []
  ): GenUISurface | undefined => {
    const ctx = buildGenUIContext({ phase, choiceIds: choices.map((c) => c.id), shelterIds, roadNames, history });
    const { components } = parseSurface(raw, ctx);
    return components.length > 0 ? { source, components } : undefined;
  };

  const buildAgentTurn = (step: RehearsalStep, source: GenUISource, stepNumber: number, history: RehearsalTurn[]): RehearsalTurn => {
    const choices = normalizeChoices(step.choices);
    return {
      id: `agent-${stepNumber}-${++turnSeqRef.current}`,
      stepNumber,
      role: 'agent',
      alertLevel: (step.alertLevel as AlertLevel) || 'Warning',
      sirenTitle: step.sirenTitle,
      narrative: step.narrative,
      critique: step.critique || undefined,
      consequence: step.consequence || undefined,
      choices,
      sceneDirective: step.sceneDirective,
      ui: surfaceFrom(step.ui, source, 'step', history, choices),
    };
  };

  const buildLocationContext = () => {
    const primaryRoute = allRoutes[0];
    const nearestRouteSummary = !primaryRoute
      ? 'No simulated shelters are mapped in this area.'
      : primaryRoute.distanceMeters === null
      ? `No simulated road route to ${primaryRoute.shelterName}: ${primaryRoute.warningReason ?? 'mapped roads do not connect'}. Do not describe any route as available.`
      : `Simulated route to ${primaryRoute.shelterName}: ${primaryRoute.distanceMeters}m (${
          primaryRoute.status === 'disrupted'
            ? `DISRUPTED - ${primaryRoute.warningReason || 'flooded/blocked'}`
            : 'no simulated disruption detected; real accessibility unknown'
        })`;

    return {
      name: environment.name,
      region: environment.region,
      homeLabel: environment.homeLabel,
      waterways: environment.waterways.map((w) => w.name),
      majorRoads: roadNames,
      reliefCentres: environment.reliefCentres.map((s) => ({ id: s.id, name: s.name })),
      exposedBuildings,
      floodedRoads,
      nearestRouteSummary,
      routeOptions: allRoutes.map((route) => ({
        shelterId: route.shelterId,
        shelterName: route.shelterName,
        status: route.status,
        distanceMeters: route.distanceMeters,
        warningReason: route.warningReason,
      })),
    };
  };

  const callRehearsalApi = async (
    action: 'start' | 'respond' | 'report',
    history: RehearsalTurn[],
    userDecision?: string
  ) => {
    const payload = {
        action,
        locationContext: buildLocationContext(),
        disasterState,
        profile,
        scenarioTheme,
        history: history.map(({ ui, ...turn }) =>
          ui ? { ...turn, ui: { components: ui.components.map((component) => ({ type: component.type })) } } : turn
        ),
        userDecision,
    };
    setStreamPhase('Connecting to the rehearsal guide.');
    setStreamPreview('');
    setStreamSurface([]);
    const previewContext = buildGenUIContext({ phase: action === 'report' ? 'report' : 'step', shelterIds, roadNames, history });
    try {
      const res = await fetch('/api/rehearsal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(50000),
      });
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        const data = await res.json();
        const requestError = new Error(data.error || 'Invalid rehearsal request.');
        requestError.name = 'InvalidRehearsalRequest';
        throw requestError;
      }
      if (!res.ok || !res.body) throw new Error('Rehearsal service unavailable');
      let completed: { result?: unknown; source?: string } | undefined;
      await readRehearsalStream(res.body, ({ event, data }) => {
        const value = data as { message?: string; text?: string; result?: unknown; source?: string };
        if (event === 'phase' && value.message) setStreamPhase(value.message);
        if (event === 'preview') setStreamPreview(value.text ?? '');
        if (event === 'surface') setStreamSurface(parseSurface(data, previewContext).components);
        if (event === 'result') completed = value;
        if (event === 'error') throw new Error(value.message || 'Rehearsal stream interrupted.');
      });
      if (!completed?.result) throw new Error('Rehearsal stream ended early.');
      const source: GenUISource = completed.source === 'guided' ? 'guided' : 'ai';
      if (source === 'guided') setUsedGuidedFallback(true);
      return { data: completed.result as RehearsalStep | RehearsalReportResponse, source };
    } catch (err) {
      if (err instanceof Error && err.name === 'InvalidRehearsalRequest') throw err;
      setUsedGuidedFallback(true);
      return { data: createGuidedFallback(payload) as RehearsalStep | RehearsalReportResponse, source: 'guided' as const };
    } finally {
      setStreamSurface([]);
    }
  };

  const handleStartRehearsal = async () => {
    setError(null);
    setLoading(true);
    setReport(null);
    try {
      const { data, source } = await callRehearsalApi('start', []);
      const step = data as RehearsalStep;
      const firstTurn = buildAgentTurn(step, source, 1, []);
      setTurns([firstTurn]);
      setPhase('active');
      if (step.sceneDirective) {
        onApplyDirective(step.sceneDirective);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start rehearsal.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitDecision = async (decisionText: string, decisionSource: DecisionSource = 'custom') => {
    const clean = decisionText.trim();
    if (!clean || loading) return;

    setError(null);
    const completedAgentTurns = turns.filter((t) => t.role === 'agent').length;
    const userTurn: RehearsalTurn = {
      id: `user-${completedAgentTurns}-${++turnSeqRef.current}`,
      stepNumber: completedAgentTurns,
      role: 'user',
      narrative: clean,
      selectedChoiceLabel: clean,
      decisionSource,
    };

    const nextHistory = [...turns, userTurn];
    setTurns(nextHistory);
    setCustomResponse('');
    setLoading(true);

    try {
      if (completedAgentTurns >= MAX_TURNS) {
        const { data, source } = await callRehearsalApi('report', nextHistory, clean);
        const result = data as RehearsalReportResponse;
        setReport({
          ...result,
          strengths: result.strengths || [],
          gaps: sortPreparednessGaps(result.gaps || []),
          householdChecklist: result.householdChecklist || [],
          ui: surfaceFrom(result.ui, source, 'report', nextHistory),
        });
        setPhase('report');
      } else {
        const { data, source } = await callRehearsalApi('respond', nextHistory, clean);
        const step = data as RehearsalStep;
        const agentTurn = buildAgentTurn(step, source, completedAgentTurns + 1, nextHistory);
        setTurns([...nextHistory, agentTurn]);
        if (step.sceneDirective) {
          onApplyDirective(step.sceneDirective);
        }
      }
    } catch (err) {
      // Revert optimistic user turn so user can retry cleanly
      setTurns(turns);
      setCustomResponse(clean);
      setError(err instanceof Error ? err.message : 'Rehearsal response failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestart = () => {
    setPhase('setup');
    setTurns([]);
    setReport(null);
    setError(null);
    setCustomResponse('');
    setUsedGuidedFallback(false);
    setStreamSurface([]);
    setSurfaceData({});
    setMapStatus('');
    onResetScene();
  };

  // Every component action is re-validated against current state before it has any effect.
  const handleSurfaceAction = (surfaceId: string, componentId: string, action: GenUIAction) => {
    const turn = turns.find((t) => t.id === surfaceId && t.role === 'agent');
    const surface = surfaceId === 'report' ? report?.ui : turn?.ui;
    const component = surface?.components.find((c) => c.id === componentId);
    const latest = [...turns].reverse().find((t) => t.role === 'agent');
    const resolved = resolveAction(component, action, {
      decisionsOpen: phase === 'active' && !loading && Boolean(turn) && turn?.id === latest?.id,
      choices: turn?.choices ?? [],
      shelterIds,
      roadNames,
    });
    if (!resolved) return;
    if (resolved.kind === 'decision') {
      void handleSubmitDecision(resolved.text, resolved.source);
      return;
    }
    onFocusScene(resolved.focus);
    setMapStatus(`Map view moved to ${focusTarget(resolved.focus, shelterNames)}.`);
  };

  const setSurfaceValue = (key: string, value: string[]) => setSurfaceData((prev) => ({ ...prev, [key]: value }));

  const handleCopyChecklist = async () => {
    if (!report) return;
    const text = [
      `SirenZero Household Preparedness Plan — ${environment.name}, ${environment.region}`,
      '',
      `Summary: ${report.readinessSummary}`,
      '',
      'Preparedness Gaps to Address:',
      ...report.gaps.map((g) => `- [${g.severity} · ${g.category}] ${g.finding} -> Action: ${g.actionItem}`),
      '',
      'Household Checklist:',
      ...report.householdChecklist.map((item) => `[ ] ${item}`),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  const latestAgentTurn = [...turns].reverse().find((t) => t.role === 'agent');
  const currentStep = turns.filter((t) => t.role === 'agent').length;

  // Components that finished streaming, shown read-only until the validated result arrives.
  const streamingSurface = streamSurface.length > 0 && (
    <div className="genui-preview" aria-busy="true">
      <span className="genui-preview__label">VISUAL GUIDE IN PROGRESS · MAY CHANGE</span>
      <GenUISurfaceView
        surfaceId="stream"
        surface={{ source: 'ai', components: streamSurface }}
        mode="preview"
        bindings={bindingsFor()}
      />
    </div>
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={reducedMotion ? false : { x: 420, opacity: 0.9 }}
          animate={{ x: 0, opacity: 1 }}
          exit={reducedMotion ? { opacity: 1 } : { x: 420, opacity: 0.9 }}
          transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
          aria-label="AI Disaster Rehearsal"
          data-testid="rehearsal-drawer"
          className="rehearsal-drawer fixed top-14 right-0 bottom-0 z-30 w-full sm:w-[440px] bg-white border-l border-slate-200 shadow-xl flex flex-col"
        >
          {/* Drawer Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between shrink-0">
            <div>
              <div className="drawer-kicker">PERSONAL PREPAREDNESS / 01</div>
              <h2
                className="text-sm font-semibold text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                AI Disaster Rehearsal
              </h2>
              <p className="text-xs text-slate-500">
                {environment.name} · {phase === 'setup' ? 'Household setup' : phase === 'active' ? `Step ${currentStep} of ${MAX_TURNS}` : 'Preparedness report'}
              </p>
            </div>
            <div className="flex items-center gap-1">
              {phase !== 'setup' && (
                <button
                  type="button"
                  onClick={handleRestart}
                  aria-label="Restart rehearsal"
                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close rehearsal drawer"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Drawer Body */}
          <p className="sr-only" role="status" aria-live="polite">{mapStatus}</p>
          <div ref={bodyRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <RehearsalVisual phase={phase} step={currentStep} disaster={disasterState} profile={profile} report={report} />
            {usedGuidedFallback && (
              <div role="status" className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                AI was unavailable or could not be reached. This rehearsal includes prewritten guidance, which does not assess your decisions. Restart later to try AI again.
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1.5"
              >
                <div className="font-semibold">Rehearsal connection issue</div>
                <p>{error}</p>
              </div>
            )}

            {/* PHASE 1: HOUSEHOLD SETUP */}
            {phase === 'setup' && (
              <div className="space-y-5">
                <p className="text-sm text-slate-600 leading-relaxed">
                  Rehearse a hypothetical flood in{' '}
                  <span className="font-medium text-slate-900">{environment.name}</span>. Make decisions, watch the simulated scene change, and receive a household preparedness report. Shelters and routes are illustrative, not verified.
                </p>

                {/* Scenario Selector */}
                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold text-slate-900">
                    01. Rehearsal Scenario
                  </legend>
                  <div className="space-y-2">
                    {SCENARIO_THEMES.map((item) => {
                      const active = scenarioTheme === item.title;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setScenarioTheme(item.title)}
                          aria-pressed={active}
                          className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'border-emerald-600 bg-emerald-50/50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="text-xs font-semibold text-slate-900">
                            {item.title}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5 leading-snug">
                            {item.summary}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* Household Context */}
                <div className="space-y-3 pt-1 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-900">
                    02. Your Household Context
                  </div>

                  <div className="flex items-center justify-between">
                    <label htmlFor="household-size" className="text-xs text-slate-700">
                      Household members
                    </label>
                    <select
                      id="household-size"
                      value={profile.householdSize}
                      onChange={(e) =>
                        setProfile((p) => ({ ...p, householdSize: Number(e.target.value) }))
                      }
                      className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-900"
                    >
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n} {n === 1 ? 'person' : 'people'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-700">Primary transport</span>
                    <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                      {(['car', 'motorcycle', 'on_foot'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setProfile((p) => ({ ...p, transportMode: mode }))}
                          aria-pressed={profile.transportMode === mode}
                          className={`px-2 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                            profile.transportMode === mode
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {mode === 'car' ? 'Car' : mode === 'motorcycle' ? 'Bike' : 'On foot'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
                    <span className="text-xs text-slate-700">
                      Includes elderly relatives or young children
                    </span>
                    <input
                      type="checkbox"
                      checked={profile.hasElderlyOrChildren}
                      onChange={(e) =>
                        setProfile((p) => ({ ...p, hasElderlyOrChildren: e.target.checked }))
                      }
                      className="w-4 h-4 accent-emerald-600 rounded"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
                    <span className="text-xs text-slate-700">
                      Emergency grab-bag & documents packed ready
                    </span>
                    <input
                      type="checkbox"
                      checked={profile.hasEmergencyKit}
                      onChange={(e) =>
                        setProfile((p) => ({ ...p, hasEmergencyKit: e.target.checked }))
                      }
                      className="w-4 h-4 accent-emerald-600 rounded"
                    />
                  </label>
                </div>

                {loading && <><ThinkingOrb label="Preparing your scenario" detail={streamPhase} />{streamPreview && <div className="stream-preview" aria-live="off"><span>RESPONSE IN PROGRESS · MAY CHANGE</span><p>{streamPreview}</p></div>}{streamingSurface}</>}
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleStartRehearsal}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {loading ? (
                    <>
                      <span>Preparing scenario...</span>
                    </>
                  ) : (
                    <>
                      <span>Begin Rehearsal</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            )}

            {/* PHASE 2: ACTIVE MULTI-TURN REHEARSAL */}
            {phase === 'active' && (
              <div className="space-y-4">
                {turns.map((turn, index) => {
                  if (turn.role === 'user') {
                    return (
                      <div
                        key={turn.id}
                        className="ml-6 p-3 rounded-lg bg-slate-900 text-white text-xs leading-relaxed"
                      >
                        <div className="text-[11px] text-slate-400 mb-0.5">Your decision</div>
                        <div>{turn.selectedChoiceLabel || turn.narrative}</div>
                      </div>
                    );
                  }

                  return (
                    <div key={turn.id} className="rehearsal-turn space-y-2.5">
                      {/* MySiren Alert Header */}
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                          {renderAlertIcon(turn.alertLevel)}
                          <span>Simulated {turn.alertLevel || 'Alert'}</span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono text-[11px] text-slate-500">
                            Turn {turn.stepNumber}/{MAX_TURNS}
                          </span>
                        </div>
                        {turn.sirenTitle && (
                          <div className="text-sm font-semibold text-slate-900">
                            {turn.sirenTitle}
                          </div>
                        )}
                      </div>

                      {/* AI Critique of Previous Decision */}
                      {turn.critique && (
                        <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200 text-xs text-slate-800 space-y-1">
                          <div className="font-semibold text-amber-900">What to reconsider</div>
                          <p className="leading-relaxed">{turn.critique}</p>
                        </div>
                      )}

                      {turn.consequence && <div className="decision-bridge" aria-label="Your decision and the next simulated change">
                        <div><span>01 / YOUR DECISION</span><p>{turns[index - 1]?.role === 'user' ? turns[index - 1].narrative : 'The rehearsal continues'}</p></div>
                        <div className="decision-bridge__arrow" aria-hidden="true">↓</div>
                        <div><span>02 / NEXT IN THE SCENARIO</span><p>{turn.consequence}</p></div>
                        <small>Hypothetical sequence · not a prediction</small>
                      </div>}

                      {/* Scenario Narrative */}
                      <p className="text-sm text-slate-800 leading-relaxed">{turn.narrative}</p>

                      {/* Generative visual guide: interactive on the latest turn, collapsed afterwards */}
                      {hasVisualAids(turn.ui) && (turn.id === latestAgentTurn?.id ? (
                        <GenUISurfaceView
                          surfaceId={turn.id}
                          surface={turn.ui}
                          mode={loading ? 'readonly' : 'interactive'}
                          bindings={bindingsFor(turn.choices)}
                          data={surfaceData}
                          onDataChange={setSurfaceValue}
                          onAction={handleSurfaceAction}
                        />
                      ) : (
                        <details className="genui-history">
                          <summary>Visual guide from turn {turn.stepNumber}</summary>
                          <GenUISurfaceView
                            surfaceId={turn.id}
                            surface={turn.ui}
                            mode="readonly"
                            bindings={bindingsFor(turn.choices)}
                            data={surfaceData}
                            onDataChange={setSurfaceValue}
                            onAction={handleSurfaceAction}
                          />
                        </details>
                      ))}
                    </div>
                  );
                })}

                {/* Active Decision Choices */}
                {!loading && latestAgentTurn?.choices && latestAgentTurn.choices.length > 0 && (
                  <DecisionDeck
                    choices={latestAgentTurn.choices}
                    cards={decisionCardsOf(latestAgentTurn.ui)}
                    source={latestAgentTurn.ui?.source ?? 'ai'}
                    onChoose={(choice, viaCard) => handleSubmitDecision(choice.label, viaCard ? 'DecisionCards' : 'choice')}
                  />
                )}

                {loading && (
                  <><ThinkingOrb label={currentStep >= MAX_TURNS ? 'Preparing your debrief' : 'Considering your decision'} detail={streamPhase} />{streamPreview && <div className="stream-preview" aria-live="off"><span>RESPONSE IN PROGRESS · MAY CHANGE</span><p>{streamPreview}</p></div>}{streamingSurface}</>
                )}
              </div>
            )}

            {/* PHASE 3: PREPAREDNESS GAP REPORT */}
            {phase === 'report' && report && (
              <div className="space-y-5" data-testid="rehearsal-report">
                <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-1.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                    <span>Preparedness Debrief Complete</span>
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {report.readinessSummary}
                  </p>
                  <p className="text-xs text-slate-600">This exercise uses simulated conditions and unverified shelters. Check official guidance for real emergencies.</p>
                </div>

                {report.ui && (
                  <GenUISurfaceView
                    surfaceId="report"
                    surface={report.ui}
                    mode="readonly"
                    bindings={bindingsFor()}
                    data={surfaceData}
                    onDataChange={setSurfaceValue}
                    onAction={handleSurfaceAction}
                  />
                )}

                {report.strengths.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-slate-900">
                      What Worked Well
                    </h3>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {report.strengths.map((s, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {s}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {report.gaps.length > 0 && <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Identified Preparedness Gaps
                  </h3>
                  <div className="space-y-2.5">
                    {report.gaps.map((gap, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg border border-slate-200 bg-white space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-900">{gap.category}</span>
                          <span
                            className={`font-medium ${
                              gap.severity === 'High'
                                ? 'text-red-700'
                                : gap.severity === 'Medium'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {gap.severity} priority
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-snug">{gap.finding}</p>
                        <p className="text-xs text-emerald-800 pt-1">
                          Next step: {gap.actionItem}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>}

                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900">
                      Personal Household Checklist
                    </h3>
                    <button
                      type="button"
                      onClick={handleCopyChecklist}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy Plan</span>
                        </>
                      )}
                    </button>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700">
                    {report.householdChecklist.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono text-slate-400">0{idx + 1}.</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={handleRestart}
                  className="w-full py-2 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-medium cursor-pointer"
                >
                  Run Another Scenario
                </button>
              </div>
            )}
          </div>

          {/* Custom Action Composer during Active Rehearsal */}
          {phase === 'active' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitDecision(customResponse);
              }}
              className="p-3.5 border-t border-slate-200 bg-slate-50 flex items-center gap-2 shrink-0"
            >
              <label htmlFor="custom-decision-input" className="sr-only">
                Describe your own evacuation decision
              </label>
              <input
                id="custom-decision-input"
                type="text"
                value={customResponse}
                maxLength={MAX_DECISION_CHARS}
                onChange={(e) => setCustomResponse(e.target.value)}
                disabled={loading}
                placeholder="Or describe your own decision..."
                className="flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 text-slate-900 placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={loading || customResponse.trim().length < 2}
                aria-label="Send custom decision"
                className="p-2 rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </form>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
