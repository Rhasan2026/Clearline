import { GoogleGenAI } from '@google/genai';

export interface LlmModerationResult {
  decision: 'approve' | 'reject' | 'quarantine';
  confidence: number;
  reason: string;
  model: string;
}

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

export async function runGeminiModeration(text: string): Promise<LlmModerationResult> {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: `Evaluate this outbound social media reply for compliance with Meta, YouTube, TikTok, and EU DSA anti-spam policies. Reject any vote/like/follow manipulation, deceptive urgency, phishing, credential requests, or harassment. Quarantine ambiguous promotional claims for human review.\n\nMessage:\n${text}`,
    system_instruction:
      'You are a strict compliance moderation classifier for an agency SMM platform. Output structured JSON only with decision (approve, reject, or quarantine), confidence (0.0 to 1.0), and a concise plain-English reason.',
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          decision: { type: 'string', enum: ['approve', 'reject', 'quarantine'] },
          confidence: { type: 'number', description: 'Confidence between 0.0 and 1.0' },
          reason: { type: 'string', description: 'Concise compliance justification' },
        },
        required: ['decision', 'confidence', 'reason'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Empty moderation response from Gemini API.');
  }
  const parsed = JSON.parse(raw) as {
    decision?: string;
    confidence?: number;
    reason?: string;
  };
  const decision =
    parsed.decision === 'approve' || parsed.decision === 'reject' || parsed.decision === 'quarantine'
      ? parsed.decision
      : 'quarantine';
  const confidence =
    typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
      ? Math.max(0, Math.min(1, parsed.confidence))
      : 0.5;
  const reason = typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason.trim() : 'Classified by Gemini.';

  return { decision, confidence, reason, model: 'gemini-helium' };
}
