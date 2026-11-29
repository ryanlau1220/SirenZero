import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import type {
  DisasterState,
  HouseholdProfile,
  RehearsalTurn,
} from '@/lib/geospatial/types';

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

interface RehearsalRequestBody {
  action: 'start' | 'respond' | 'report';
  locationContext: {
    name: string;
    region: string;
    homeLabel: string;
    waterways: string[];
    majorRoads: string[];
    reliefCentres: Array<{ id: string; name: string; elevation: number; capacity: number }>;
    exposedBuildings: number;
    floodedRoads: number;
    nearestRouteSummary: string;
  };
  disasterState: DisasterState;
  profile: HouseholdProfile;
  scenarioTheme: string;
  history: RehearsalTurn[];
  userDecision?: string;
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
      description: 'Short MySiren-inspired alert headline grounded in this neighbourhood (max 10 words).',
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
        'Concise, realistic present-tense scenario prompt (2-3 sentences) naming actual roads, rivers, or relief centres from the context and posing an immediate decision.',
    },
    choices: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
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
  },
  required: ['alertLevel', 'sirenTitle', 'critique', 'consequence', 'narrative', 'choices', 'sceneDirective'],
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
  },
  required: ['readinessSummary', 'strengths', 'gaps', 'householdChecklist'],
};

export async function POST(req: NextRequest) {
  const ai = getGeminiClient();
  if (!ai) {
    return NextResponse.json(
      {
        error:
          'Gemini API key is not configured on the server. Please configure GEMINI_API_KEY in Settings > Secrets.',
      },
      { status: 503 }
    );
  }

  let body: RehearsalRequestBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid rehearsal request payload.' }, { status: 400 });
  }

  const { action, locationContext, disasterState, profile, scenarioTheme, history, userDecision } = body;
  if (!action || !locationContext || !profile) {
    return NextResponse.json({ error: 'Missing required rehearsal context.' }, { status: 400 });
  }

  const systemInstruction = `You are SirenZero, a calm, authoritative, practical disaster preparedness coach inspired by Malaysia's MySiren emergency warning system.
Your job is to guide residents through realistic hypothetical disaster rehearsals grounded in THEIR exact reconstructed neighbourhood so they bridge the gap between hearing a warning and acting safely.
Rules:
- Always reference the actual street names, river/canal names, and PPS relief centre names provided in the neighbourhood context.
- Challenge assumptions constructively (e.g., driving into ankle-deep moving floodwater, delaying evacuation to pack non-essentials, forgetting elderly mobility or power/comms outages, or assuming the closest road is passable).
- Keep language crisp, clear, and grounded in Malaysian/regional emergency preparedness best practices (NADMA, JPS, MySiren, PPS).
- Never claim this is a live real-time emergency prediction or certified navigation tool; keep tone focused on rehearsal and readiness.`;

  const contextBlock = `
NEIGHBOURHOOD CONTEXT:
- Area: ${locationContext.name}, ${locationContext.region}
- Starting Point: ${locationContext.homeLabel}
- Waterways: ${locationContext.waterways.join(', ') || 'Local drainage network'}
- Major Roads: ${locationContext.majorRoads.join(', ')}
- Relief Centres (PPS): ${locationContext.reliefCentres.map((s) => `${s.name} [id=${s.id}, elev=${s.elevation}m, cap=${s.capacity}]`).join('; ')}
- Current 3D Simulation State: floodDepth=${disasterState.floodDepth}m, blockedRoads=${disasterState.blockages.map((b) => b.roadName).join(', ') || 'none'}, exposedBuildings=${locationContext.exposedBuildings}, floodedRoads=${locationContext.floodedRoads}
- Route Status: ${locationContext.nearestRouteSummary}

HOUSEHOLD PROFILE:
- Household Size: ${profile.householdSize}
- Elderly or Young Children: ${profile.hasElderlyOrChildren ? 'Yes' : 'No'}
- Primary Transport: ${profile.transportMode}
- Prepared Grab-Bag / Emergency Kit: ${profile.hasEmergencyKit ? 'Yes' : 'No'}

SCENARIO THEME: ${scenarioTheme}
`;

  const transcript = history
    .map((t) =>
      t.role === 'agent'
        ? `[Turn ${t.stepNumber} - SirenZero (${t.alertLevel ?? 'Alert'})]: ${t.sirenTitle ?? ''} — ${t.narrative}`
        : `[User Decision]: ${t.selectedChoiceLabel || t.narrative}`
    )
    .join('\n');

  let prompt = '';
  let schema: object = STEP_RESPONSE_SCHEMA;

  if (action === 'start') {
    prompt = `${contextBlock}
Initiate Turn 1 of a 3-turn MySiren-inspired disaster rehearsal for this neighbourhood.
Set an authentic initial emergency warning (e.g., rapid river surge or monsoon alert), set floodDepth to around 0.65m–0.95m (or block 1 road if road disruption), highlight the best initial relief centre id, and present 3 nuanced realistic choices for the resident's first response. Set critique and consequence to empty strings on Turn 1.`;
  } else if (action === 'respond') {
    const nextTurnNum = history.filter((h) => h.role === 'agent').length + 1;
    prompt = `${contextBlock}
REHEARSAL TRANSCRIPT SO FAR:
${transcript}

LATEST USER DECISION:
"${userDecision ?? ''}"

Respond as Turn ${nextTurnNum} of 3:
1. Directly critique the user's decision with specific local awareness (what worked, what risk they underestimated given their household profile and actual road/water conditions).
2. Escalate the hypothetical scenario realistically (e.g. water rising further to 1.25m–1.85m, or a named arterial road becoming blocked/congested, or shelter access changing).
3. Provide 3 new nuanced choices for the next immediate action.`;
  } else {
    schema = REPORT_RESPONSE_SCHEMA;
    prompt = `${contextBlock}
COMPLETE REHEARSAL TRANSCRIPT:
${transcript}
${userDecision ? `FINAL USER DECISION: "${userDecision}"` : ''}

Generate the personalized Preparedness Gap Report & Household Action Plan based specifically on the decisions made during this rehearsal, the household profile, and this neighbourhood's actual streets and PPS relief centres.`;
  }

  const modelsToTry = ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < modelsToTry.length; attempt++) {
    const model = modelsToTry[attempt];
    try {
      const config: {
        systemInstruction: string;
        responseMimeType: string;
        responseSchema: object;
        thinkingConfig?: { thinkingLevel: ThinkingLevel };
      } = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: schema,
      };
      if (model === 'gemini-4-hydrogen') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config,
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        return NextResponse.json(
          { error: 'AI rehearsal agent returned an empty response. Please try again.' },
          { status: 502 }
        );
      }

      const parsed = JSON.parse(rawText);
      return NextResponse.json({ result: parsed });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('overloaded');

      if (isTransient && attempt < modelsToTry.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
        continue;
      }
      break;
    }
  }

  const rawMsg = lastError instanceof Error ? lastError.message : 'Unexpected error calling Gemini API.';
  const status =
    rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED')
      ? 429
      : rawMsg.includes('403') || rawMsg.includes('API_KEY')
      ? 403
      : rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE')
      ? 503
      : 502;

  const friendlyMessage =
    status === 403
      ? 'Gemini API authentication failed. Please check GEMINI_API_KEY in Settings > Secrets.'
      : status === 429
      ? 'Gemini API rate limit reached. Please wait a moment and try again.'
      : status === 503
      ? 'The AI rehearsal service is momentarily busy due to high demand. Please click Begin Rehearsal again in a few seconds.'
      : 'Unable to complete the AI rehearsal step right now. Please try again.';

  return NextResponse.json({ error: friendlyMessage }, { status });
}
