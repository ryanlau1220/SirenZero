import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { GENUI_SYSTEM_GUIDE, buildSurfaceSchema, surfaceInstruction } from '@/lib/genui/agent';
import { isGenUIComponentType } from '@/lib/genui/catalog';
import { parseSurface, toWireSurface } from '@/lib/genui/validate';
import { createGuidedFallback } from '@/lib/rehearsal/guidedFallback';
import { finalizeRehearsalResult, requestGenUIContext } from '@/lib/rehearsal/response';
import {
  rehearsalRequestSchema,
  reportResponseSchema,
  stepResponseSchema,
  type RehearsalRequest,
} from '@/lib/rehearsal/schemas';
import { partialJsonArrayItems, partialJsonString } from '@/lib/rehearsal/stream';
import { clientKey, createRateLimiter, readJsonBody, tooManyRequests } from '@/lib/server/rateLimit';

const MAX_BODY_BYTES = 64 * 1024;
// A full rehearsal is 4 requests (start, 2 responses, report), so this allows about 5 per 10 minutes.
const perClientLimiter = createRateLimiter({ limit: 20, windowMs: 10 * 60 * 1000 });
// Caps Gemini spend per server instance even if many addresses are used.
const perInstanceLimiter = createRateLimiter({ limit: 120, windowMs: 60 * 1000 });

type HistoryTurn = RehearsalRequest['history'][number];

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

type StreamEmitter = (event: string, data: unknown) => void;

const FIRST_CHUNK_TIMEOUT_MS = 12000;
const STREAM_IDLE_TIMEOUT_MS = 8000;
const ATTEMPT_TIMEOUT_MS = 24000;
const ROUTE_BUDGET_MS = 42000;
const MIN_ATTEMPT_MS = 6000;

function eventResponse(run: (emit: StreamEmitter) => Promise<unknown>) {
  const encoder = new TextEncoder();
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit: StreamEmitter = (event, data) => {
        if (!cancelled) controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        const result = await run(emit);
        emit('result', result);
      } catch {
        emit('error', { message: 'The rehearsal connection was interrupted.' });
      } finally {
        if (!cancelled) controller.close();
      }
    },
    cancel() { cancelled = true; },
  });
  return new Response(stream, { headers: {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',
  } });
}

const STEP_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    alertLevel: {
      type: Type.STRING,
      description: 'One of: Advisory, Warning, Danger',
    },
    sirenTitle: {
      type: Type.STRING,
      description: 'Short simulated alert headline (max 10 words).',
    },
    critique: {
      type: Type.STRING,
      description:
        'For follow-up turns: direct, constructive critique challenging the user decision and noting hidden risks or blind spots. Empty string on step 1.',
    },
    consequence: {
      type: Type.STRING,
      description:
        'What visibly changes in the neighbourhood right now (rising river, traffic jam on named road, shelter crowding). Empty string on step 1.',
    },
    narrative: {
      type: Type.STRING,
      description:
        'Concise hypothetical scenario prompt (2-3 sentences) using supplied place names and posing an immediate decision.',
    },
    choices: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, description: 'Short unique id such as "a", "b" or "c".' },
          label: { type: Type.STRING, description: 'Short concrete action (4-9 words).' },
          detail: { type: Type.STRING, description: 'Brief nuance or trade-off (max 14 words).' },
        },
        required: ['id', 'label', 'detail'],
      },
      description: 'Exactly 3 realistic, nuanced decision options (not obviously right vs cartoonishly wrong).',
    },
    sceneDirective: {
      type: Type.OBJECT,
      properties: {
        setFloodDepth: {
          type: Type.NUMBER,
          description: 'Target flood water depth in meters between 0.2 and 2.3 matching scenario escalation.',
        },
        blockRoadName: {
          type: Type.STRING,
          description: 'Exact name of one road from majorRoads to mark blocked, or empty string if none.',
        },
        highlightShelterId: {
          type: Type.STRING,
          description: 'Exact id of one relief centre from reliefCentres to highlight, or empty string.',
        },
        rainIntensity: {
          type: Type.NUMBER,
          description: 'Rain intensity between 0 and 1.',
        },
      },
      required: ['setFloodDepth', 'blockRoadName', 'highlightShelterId', 'rainIntensity'],
    },
    ui: buildSurfaceSchema('step'),
  },
  required: ['alertLevel', 'sirenTitle', 'critique', 'consequence', 'narrative', 'choices', 'sceneDirective', 'ui'],
  propertyOrdering: ['alertLevel', 'sirenTitle', 'critique', 'consequence', 'narrative', 'choices', 'sceneDirective', 'ui'],
};

const REPORT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    readinessSummary: {
      type: Type.STRING,
      description: '2-3 sentence honest synthesis of how the household handled the rehearsal.',
    },
    strengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-3 concrete strengths observed from their decisions.',
    },
    gaps: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description: 'One of: Timing, Route Awareness, Household Readiness, Shelter Knowledge',
          },
          severity: {
            type: Type.STRING,
            description: 'One of: High, Medium, Low',
          },
          finding: {
            type: Type.STRING,
            description: 'Specific preparedness gap exposed during this neighbourhood rehearsal.',
          },
          actionItem: {
            type: Type.STRING,
            description: 'Concrete real-world action the household should take before monsoon season.',
          },
        },
        required: ['category', 'severity', 'finding', 'actionItem'],
      },
      description: '3-4 specific, actionable preparedness gaps.',
    },
    householdChecklist: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '5 practical, neighbourhood-specific items tailored to this household profile and local relief centres.',
    },
    ui: buildSurfaceSchema('report'),
  },
  required: ['readinessSummary', 'strengths', 'gaps', 'householdChecklist', 'ui'],
  propertyOrdering: ['readinessSummary', 'strengths', 'gaps', 'householdChecklist', 'ui'],
};

export async function POST(req: NextRequest) {
  const clientLimit = perClientLimiter.check(clientKey(req.headers));
  if (!clientLimit.allowed) return tooManyRequests(clientLimit.retryAfterSeconds);
  const instanceLimit = perInstanceLimiter.check('all');
  if (!instanceLimit.allowed) return tooManyRequests(instanceLimit.retryAfterSeconds);

  let raw: unknown;
  try {
    raw = await readJsonBody(req, MAX_BODY_BYTES);
  } catch {
    return NextResponse.json({ error: 'Invalid rehearsal request payload.' }, { status: 400 });
  }
  if (raw === undefined) {
    return NextResponse.json({ error: 'Rehearsal request is too large.' }, { status: 413 });
  }
  const parsedBody = rehearsalRequestSchema.safeParse(raw);
  if (!parsedBody.success) {
    return NextResponse.json({ error: 'Missing or invalid rehearsal context.' }, { status: 400 });
  }
  const body: RehearsalRequest = parsedBody.data;
  const { action, locationContext, disasterState, profile, scenarioTheme, history, userDecision } = body;
  const responseSchema =
    action === 'report'
      ? reportResponseSchema
      : stepResponseSchema({
          majorRoads: locationContext.majorRoads,
          shelterIds: locationContext.reliefCentres.map((s) => s.id),
        });
  const ai = getGeminiClient();
  if (!ai) {
    const result = { result: finalizeRehearsalResult(body, createGuidedFallback(body)).result, source: 'guided' };
    if (req.headers.get('accept')?.includes('text/event-stream')) {
      return eventResponse(async (emit) => { emit('phase', { message: 'AI is unavailable. Preparing guided practice.' }); return result; });
    }
    return NextResponse.json(result);
  }

  const systemInstruction = `You are SirenZero, a calm, authoritative, practical disaster preparedness coach inspired by Malaysia's MySiren emergency warning system.
Your job is to guide residents through realistic hypothetical disaster rehearsals grounded in THEIR exact reconstructed neighbourhood so they bridge the gap between hearing a warning and acting safely.
Rules:
- This is a hypothetical exercise, never an official MySiren alert. Roads and waterways may be mapped or illustrated; all conditions are imagined. Ground elevations in the simulation are estimated, not measured, so never describe an area as higher or lower ground.
- The suggested shelter locations are simulation placeholders, not verified or operational PPS. Never claim they are official, open, safe, higher ground, or reachable. Do not invent capacities or elevations.
- Reference supplied place names only when useful, and describe road closures, flooding and route status as simulated. Never invent additional local facts.
- The consequence must describe only changes represented by sceneDirective (flood depth, rain, blocked road or highlighted shelter). Tie critique and report findings to actual user decisions and household details; do not invent choices.
- Discuss possible risks and trade-offs, not definitive outcomes. Never claim a choice saved anyone, that a route is safe, or that rescue will arrive. Do not invent what the household did or possessed.
- Challenge assumptions constructively (e.g., driving into ankle-deep moving floodwater, delaying evacuation to pack non-essentials, forgetting elderly mobility or power/comms outages, or assuming the closest road is passable).
- Keep language crisp and focus on established general preparedness practices. Do not claim guidance was verified against an authority.
- Never claim this is a live real-time emergency prediction or certified navigation tool; keep tone focused on rehearsal and readiness.

${GENUI_SYSTEM_GUIDE}`;

  const routeStatusText = {
    clear: 'no simulated disruption',
    disrupted: 'disrupted',
    no_connected_route: 'no connected road route',
    no_road_access: 'no road access',
  } as const;
  const routeStatusLine = (locationContext.routeOptions ?? [])
    .map((route) => {
      const distance = route.distanceMeters === null ? '' : ` ~${Math.round(route.distanceMeters)}m,`;
      const reason = route.status !== 'clear' && route.warningReason ? ` (${route.warningReason})` : '';
      return `${route.shelterName} [id=${route.shelterId}]:${distance} ${routeStatusText[route.status]}${reason}`;
    })
    .join('; ') || 'not supplied';

  const contextBlock = `
NEIGHBOURHOOD CONTEXT:
- Area: ${locationContext.name}, ${locationContext.region}
- Starting Point: ${locationContext.homeLabel}
- Waterways: ${locationContext.waterways.join(', ') || 'Local drainage network'}
- Major Roads: ${locationContext.majorRoads.join(', ') || 'none named (leave blockRoadName empty)'}
- Simulated shelter placeholders (not verified PPS): ${locationContext.reliefCentres.map((s) => `${s.name} [id=${s.id}]`).join('; ') || 'none'}
- Current 3D Simulation State: floodDepth=${disasterState.floodDepth}m, blockedRoads=${disasterState.blockages.map((b) => b.roadName).join(', ') || 'none'}, exposedBuildings=${locationContext.exposedBuildings}, floodedRoads=${locationContext.floodedRoads}
- Route Status: ${locationContext.nearestRouteSummary}
- Simulated route status per shelter (before this turn's scene update): ${routeStatusLine}

HOUSEHOLD PROFILE:
- Household Size: ${profile.householdSize}
- Elderly or Young Children: ${profile.hasElderlyOrChildren ? 'Yes' : 'No'}
- Primary Transport: ${profile.transportMode}
- Prepared Grab-Bag / Emergency Kit: ${profile.hasEmergencyKit ? 'Yes' : 'No'}

SCENARIO THEME: ${scenarioTheme}
`;

  // Only component type names are read from the client-supplied history.
  const componentsShown = (turn: HistoryTurn) => {
    const components = Array.isArray(turn.ui?.components) ? turn.ui.components : [];
    const types = components.map((component) => component?.type).filter(isGenUIComponentType);
    return types.length > 0 ? ` (visual guide: ${types.join(', ')})` : '';
  };
  const decisionVia = (turn: HistoryTurn) =>
    turn.decisionSource && isGenUIComponentType(turn.decisionSource) ? ` via ${turn.decisionSource}` : '';
  const transcript = history
    .map((t) =>
      t.role === 'agent'
        ? `[Turn ${t.stepNumber} - SirenZero (${t.alertLevel ?? 'Alert'})]: ${t.sirenTitle ?? ''} — ${t.narrative}${componentsShown(t)}`
        : `[User Decision for Turn ${t.stepNumber}${decisionVia(t)}]: ${t.selectedChoiceLabel || t.narrative}`
    )
    .join('\n');

  let prompt = '';
  let schema: object = STEP_RESPONSE_SCHEMA;

  if (action === 'start') {
    prompt = `${contextBlock}
Initiate Turn 1 of a 3-turn hypothetical disaster rehearsal for this neighbourhood.
Set a clearly simulated initial warning, set floodDepth to around 0.65m–0.95m (or block 1 road if road disruption), optionally highlight a simulated shelter id, and present 3 nuanced choices for the resident's first response. Set critique and consequence to empty strings on Turn 1.
${surfaceInstruction('start')}`;
  } else if (action === 'respond') {
    const nextTurnNum = history.filter((h) => h.role === 'agent').length + 1;
    prompt = `${contextBlock}
REHEARSAL TRANSCRIPT SO FAR:
${transcript}

LATEST USER DECISION:
"${userDecision ?? ''}"

Respond as Turn ${nextTurnNum} of 3:
1. Directly critique the user's decision based on their household profile and the simulated road and water conditions.
2. Escalate the hypothetical scenario realistically (e.g. water rising further to 1.25m–1.85m, or a named arterial road becoming blocked/congested, or shelter access changing).
3. Provide 3 new nuanced choices for the next immediate action.
4. ${surfaceInstruction('respond')}`;
  } else {
    schema = REPORT_RESPONSE_SCHEMA;
    prompt = `${contextBlock}
COMPLETE REHEARSAL TRANSCRIPT:
${transcript}
${userDecision ? `FINAL USER DECISION: "${userDecision}"` : ''}

Generate the personalized Preparedness Gap Report & Household Action Plan based specifically on the decisions made during this rehearsal and the household profile. Refer to simulated locations only as exercise placeholders; recommend checking official information for actual shelters and routes.
${surfaceInstruction('report')}`;
  }

  // Components streamed before the result are validated without choice links; the
  // browser renders them read-only until the complete, fully validated result arrives.
  const previewContext = requestGenUIContext(body);

  const run = async (emit: StreamEmitter) => {
  // Only models compatible with this text and structured-output workflow belong here.
  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'] as const;
  // Stay inside the browser's 50 s request budget so it receives guided practice, not a timeout.
  const deadline = Date.now() + ROUTE_BUDGET_MS;

  for (let attempt = 0; attempt < modelsToTry.length; attempt++) {
    const model = modelsToTry[attempt];
    const remaining = deadline - Date.now();
    if (remaining < MIN_ATTEMPT_MS) break;
    emit('phase', { message: attempt === 0 ? 'Connecting to the rehearsal guide.' : 'Trying another available model.', attempt: attempt + 1 });
    emit('preview', { text: '' });
    emit('surface', { components: [] });
    // Abort when the model is slow to start or stalls mid-stream, not merely because the
    // structured response (narrative plus visual guide) takes a few seconds to complete.
    const stall = new AbortController();
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    const armStallTimer = (ms: number) => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => stall.abort(new DOMException('Model stream stalled', 'TimeoutError')), ms);
    };
    armStallTimer(FIRST_CHUNK_TIMEOUT_MS);
    try {
      const config: {
        systemInstruction: string;
        responseMimeType: string;
        responseSchema: object;
        thinkingConfig?: { thinkingLevel: ThinkingLevel };
        abortSignal: AbortSignal;
      } = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: schema,
        abortSignal: AbortSignal.any([req.signal, stall.signal, AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remaining))]),
      };

      const response = await ai.models.generateContentStream({
        model,
        contents: prompt,
        config,
      });

      let rawText = '';
      let previousPreview = '';
      let streamedComponents = 0;
      let receiving = false;
      for await (const chunk of response) {
        armStallTimer(STREAM_IDLE_TIMEOUT_MS);
        const text = chunk.text ?? '';
        if (!text) continue;
        if (!receiving) { emit('phase', { message: 'Receiving the scenario response.' }); receiving = true; }
        rawText += text;
        const preview = partialJsonString(rawText, action === 'report' ? 'readinessSummary' : 'narrative');
        if (preview && preview !== previousPreview) { emit('preview', { text: preview }); previousPreview = preview; }
        const streamed = partialJsonArrayItems(rawText, ['ui', 'components']);
        if (streamed.length > streamedComponents) {
          streamedComponents = streamed.length;
          if (streamedComponents === 1) emit('phase', { message: 'Composing the visual guide.' });
          emit('surface', toWireSurface(parseSurface({ components: streamed }, previewContext).components));
        }
      }
      rawText = rawText.trim();
      if (!rawText) throw new Error('Empty model response');

      const json: unknown = JSON.parse(rawText);
      const validated = responseSchema.safeParse(json);
      if (!validated.success) {
        console.error('Rehearsal model response failed validation', {
          model,
          issues: validated.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.code}`),
        });
        throw new Error('Invalid model response');
      }
      // The zod schema strips `ui`; the catalog validator checks it on its own and drops
      // invalid components instead of failing the turn.
      const ui = json && typeof json === 'object' ? (json as { ui?: unknown }).ui : undefined;
      const finalized = finalizeRehearsalResult(body, { ...validated.data, ui });
      if (finalized.issues.length > 0) {
        console.warn('Generative UI output adjusted by validation', { model, issues: finalized.issues.slice(0, 8) });
      }
      return { result: finalized.result, source: 'ai' };
    } catch (err) {
      if (req.signal.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      const statusMatch = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
      console.error('Rehearsal model request failed', {
        model,
        status: statusMatch?.[1] ?? 'unknown',
        errorName: err instanceof Error ? err.name : 'unknown',
        causeCode: err instanceof Error && err.cause && typeof err.cause === 'object' && 'code' in err.cause
          ? String(err.cause.code).slice(0, 40)
          : undefined,
      });
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('overloaded');

      const unavailableModel = msg.includes('404') || msg.includes('NOT_FOUND') || msg.includes('not supported');
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      if ((isTransient || unavailableModel || timedOut || err instanceof TypeError || err instanceof SyntaxError || ['500', '502', '504'].includes(statusMatch?.[1] ?? '') || msg === 'Empty model response' || msg === 'Invalid model response' || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) && attempt < modelsToTry.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
        continue;
      }
      break;
    } finally {
      clearTimeout(stallTimer);
    }
  }

  emit('preview', { text: '' });
  emit('surface', { components: [] });
  emit('phase', { message: 'AI is unavailable. Preparing guided practice.' });
  return { result: finalizeRehearsalResult(body, createGuidedFallback(body)).result, source: 'guided' };
  };

  if (req.headers.get('accept')?.includes('text/event-stream')) return eventResponse(run);
  return NextResponse.json(await run(() => {}));
}
