import {
  getGenerativeModel,
  InferenceMode,
  type AI,
  type GenerativeModel,
} from 'firebase/ai';
import { normalizeInferenceSource, type Phase0InferenceResult } from './types';

/**
 * Verified from installed @firebase/ai@3.1.0 constants:
 * DEFAULT_HYBRID_IN_CLOUD_MODEL = "gemini-3.5-flash-lite".
 * Omitting inCloudParams lets the SDK use its current verified default model.
 */
export function createCloudModel(
  ai: AI,
  modelFactory: typeof getGenerativeModel = getGenerativeModel,
): GenerativeModel {
  return modelFactory(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
  });
}

export async function runCloudInference(
  model: Pick<GenerativeModel, 'generateContent'>,
  approvedPrompt: string,
  approvalConfirmed: boolean,
  options: { signal?: AbortSignal } = {},
): Promise<Phase0InferenceResult> {
  if (!approvalConfirmed) {
    throw new Error('Explicit user approval of the exact cloud prompt is required before sending.');
  }

  const trimmed = approvedPrompt.trim();
  if (!trimmed) {
    throw new Error('Approved cloud prompt must not be empty.');
  }

  const startedAt = performance.now();
  const result = await model.generateContent(
    trimmed,
    options.signal ? { signal: options.signal } : undefined,
  );
  const elapsedMs = Math.round(performance.now() - startedAt);
  const rawInferenceSource = result.response.inferenceSource;
  const text = result.response.text();

  return {
    requestedMode: 'ONLY_IN_CLOUD',
    actualSource: normalizeInferenceSource(rawInferenceSource),
    rawInferenceSource,
    text,
    inputChars: trimmed.length,
    outputChars: text.length,
    elapsedMs,
    completedAt: new Date().toISOString(),
  };
}
