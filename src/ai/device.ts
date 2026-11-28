import {
  getGenerativeModel,
  InferenceMode,
  type AI,
  type GenerativeModel,
  type LanguageModelCreateOptions,
  type OnDeviceParams,
} from 'firebase/ai';
import {
  normalizeInferenceSource,
  type DeviceAvailabilityStatus,
  type DiagnosticPatternId,
  type JsonValidationOutcome,
  type OnDeviceEngineState,
  type Phase0InferenceResult,
  type SchemaStageId,
} from './types';

/**
 * Shared text-only createOptions kept strictly identical across availability check
 * and all A/B/C/D comparison models so there is zero availability/config mismatch.
 */
export const TEXT_ONLY_CREATE_OPTIONS: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export const TEXT_ONLY_ON_DEVICE_PARAMS: OnDeviceParams = {
  createOptions: TEXT_ONLY_CREATE_OPTIONS,
};

/**
 * Progressive JSON Schemas for A/B/C/D responseConstraint diagnostics (TASK 02).
 * Deliberately avoids `maxItems` and `additionalProperties: false` which can trigger
 * grammar-compiler stalls or kErrorUnknown in Chromium's on-device model service.
 */
export const SCHEMA_STAGES: Record<
  SchemaStageId,
  {
    label: string;
    description: string;
    schema: Record<string, unknown>;
    buildPrompt: (sampleText: string) => string;
  }
> = {
  'stage1-minimal': {
    label: 'Stage 1: Minimal Object ({ ok, label })',
    description: 'Flat 2-key object, no arrays/enums/maxItems/additionalProperties.',
    schema: {
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        label: { type: 'string' },
      },
      required: ['ok', 'label'],
    },
    buildPrompt: (sampleText) =>
      `Classify whether this text contains personal or financial info. Return ONLY JSON {"ok":true|false,"label":"sensitive"|"general"}. Text: ${sampleText}`,
  },
  'stage2-string-array': {
    label: 'Stage 2: Flat String Array ({ items: string[] })',
    description: 'Extracts exact sensitive substrings as a flat string array (no nested objects).',
    schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: { type: 'string' },
        },
      },
      required: ['items'],
    },
    buildPrompt: (sampleText) =>
      `Extract exact sensitive substrings (names, company names, emails, phones, amounts, reference codes) verbatim from the text. Return ONLY valid JSON {"items":["..."]}. Text: ${sampleText}`,
  },
  'stage3-typed-spans': {
    label: 'Stage 3: Semantic Firewall Spans ({ spans: [{ text, kind }] })',
    description: 'Typed span objects with enum kinds (without maxItems or additionalProperties).',
    schema: {
      type: 'object',
      properties: {
        spans: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              kind: {
                type: 'string',
                enum: ['person', 'organization', 'email', 'phone', 'amount', 'identifier', 'other'],
              },
            },
            required: ['text', 'kind'],
          },
        },
      },
      required: ['spans'],
    },
    buildPrompt: (sampleText) =>
      `Extract exact sensitive substrings verbatim with kind (person, organization, email, phone, amount, identifier, other). Return ONLY valid JSON {"spans":[{"text":"...","kind":"..."}]}. Text: ${sampleText}`,
  },
};

export const UNSUPPORTED_ON_DEVICE_PARAMS: OnDeviceParams = {
  createOptions: {
    expectedInputs: [{ type: 'text', languages: ['zz'] }],
    expectedOutputs: [{ type: 'text', languages: ['zz'] }],
  },
};

const ALLOWED_STAGE3_KINDS = new Set([
  'person',
  'organization',
  'email',
  'phone',
  'amount',
  'identifier',
  'other',
]);

function matchesStageSchema(stage: SchemaStageId, parsed: unknown): { ok: boolean; reason?: string } {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'Root value is not a JSON object.' };
  }
  const obj = parsed as Record<string, unknown>;

  if (stage === 'stage1-minimal') {
    if (typeof obj.ok !== 'boolean' || typeof obj.label !== 'string') {
      return { ok: false, reason: 'Expected { ok: boolean, label: string }.' };
    }
    return { ok: true };
  }

  if (stage === 'stage2-string-array') {
    if (!Array.isArray(obj.items) || !obj.items.every((item) => typeof item === 'string')) {
      return { ok: false, reason: 'Expected { items: string[] }.' };
    }
    return { ok: true };
  }

  if (!Array.isArray(obj.spans)) {
    return { ok: false, reason: 'Expected { spans: Array<{ text, kind }> }.' };
  }
  for (const span of obj.spans) {
    if (
      !span ||
      typeof span !== 'object' ||
      typeof (span as { text?: unknown }).text !== 'string' ||
      typeof (span as { kind?: unknown }).kind !== 'string' ||
      !ALLOWED_STAGE3_KINDS.has((span as { kind: string }).kind)
    ) {
      return { ok: false, reason: 'Invalid span entry or unsupported kind.' };
    }
  }
  return { ok: true };
}

function stripMarkdownJsonFence(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1] ? match[1].trim() : null;
}

/**
 * Strict local TypeScript validation of model JSON output (TASK 02 & TASK 03).
 * Distinguishes strict raw JSON from markdown-fenced JSON; never trusts model output blindly.
 */
export function validateStageJsonOutput(
  stage: SchemaStageId,
  rawText: string,
): JsonValidationOutcome {
  try {
    const parsed = JSON.parse(rawText.trim()) as unknown;
    const check = matchesStageSchema(stage, parsed);
    if (check.ok) {
      return { validStrict: true, validAfterFenceStrip: true };
    }
    return { validStrict: false, validAfterFenceStrip: false, reason: check.reason };
  } catch (strictErr) {
    const stripped = stripMarkdownJsonFence(rawText);
    if (stripped) {
      try {
        const parsed = JSON.parse(stripped) as unknown;
        const check = matchesStageSchema(stage, parsed);
        if (check.ok) {
          return {
            validStrict: false,
            validAfterFenceStrip: true,
            reason: 'Wrapped in markdown code fence (valid after fence strip).',
          };
        }
        return { validStrict: false, validAfterFenceStrip: false, reason: check.reason };
      } catch {
        // fall through
      }
    }
    const msg = strictErr instanceof Error ? strictErr.message : String(strictErr);
    return { validStrict: false, validAfterFenceStrip: false, reason: `JSON.parse failed: ${msg}` };
  }
}

interface DiagnosticLanguageModelGlobal {
  LanguageModel?: {
    availability?: (options?: unknown) => Promise<string>;
  };
}

/**
 * Diagnostic check only (docs/06-firebase.md).
 * Always passes the exact createOptions used by our ONLY_ON_DEVICE models.
 */
export async function checkChromePromptApiAvailability(
  createOptions: LanguageModelCreateOptions = TEXT_ONLY_CREATE_OPTIONS,
): Promise<{
  status: DeviceAvailabilityStatus;
  detail: string;
}> {
  const globalObj = globalThis as unknown as DiagnosticLanguageModelGlobal;
  if (!globalObj.LanguageModel || typeof globalObj.LanguageModel.availability !== 'function') {
    return {
      status: 'unsupported-api',
      detail: 'globalThis.LanguageModel.availability() is not exposed in this browser.',
    };
  }

  try {
    const rawStatus = await globalObj.LanguageModel.availability(createOptions);
    if (
      rawStatus === 'available' ||
      rawStatus === 'downloadable' ||
      rawStatus === 'downloading' ||
      rawStatus === 'unavailable'
    ) {
      return {
        status: rawStatus,
        detail: `LanguageModel.availability(exact createOptions) returned "${rawStatus}" (diagnostic only).`,
      };
    }
    return {
      status: 'error',
      detail: `Unexpected availability value: "${String(rawStatus)}".`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'error',
      detail: `Diagnostic availability check failed: ${message}`,
    };
  }
}

export function createOnDeviceModel(
  ai: AI,
  modelFactory: typeof getGenerativeModel = getGenerativeModel,
): GenerativeModel {
  return modelFactory(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: TEXT_ONLY_ON_DEVICE_PARAMS,
  });
}

export function createConstrainedOnDeviceModel(
  ai: AI,
  stage: SchemaStageId,
  modelFactory: typeof getGenerativeModel = getGenerativeModel,
): GenerativeModel {
  return modelFactory(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: TEXT_ONLY_CREATE_OPTIONS,
      promptOptions: {
        responseConstraint: SCHEMA_STAGES[stage].schema,
      },
    },
  });
}

/**
 * Official MVP Semantic Firewall model (D008):
 * Pattern D (`generateContentStream` + `responseConstraint`) with Stage 2 flat string array
 * (`{ items: string[] }`) strictly under `InferenceMode.ONLY_ON_DEVICE`.
 */
export function createSemanticStage2Model(
  ai: AI,
  modelFactory: typeof getGenerativeModel = getGenerativeModel,
): GenerativeModel {
  return createConstrainedOnDeviceModel(ai, 'stage2-string-array', modelFactory);
}

/**
 * Diagnostic model for T04 Fail-Closed verification:
 * Requests an unsupported language ('zz') under ONLY_ON_DEVICE to verify the SDK throws
 * locally without ever falling back to cloud.
 */
export function createUnsupportedOnDeviceModel(
  ai: AI,
  modelFactory: typeof getGenerativeModel = getGenerativeModel,
): GenerativeModel {
  return modelFactory(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: UNSUPPORTED_ON_DEVICE_PARAMS,
  });
}

export async function initializeOnDeviceModel(
  model: Pick<GenerativeModel, 'initializeDeviceModel'>,
  onDownloadProgress?: (progressValue: number) => void,
): Promise<{ initMs: number }> {
  const startedAt = performance.now();
  await model.initializeDeviceModel(onDownloadProgress);
  return { initMs: Math.round(performance.now() - startedAt) };
}

export class LocalInferenceAbortError extends Error {
  readonly code: 'APP_DISCARDED' | 'TIMEOUT' | 'CONCURRENT_IN_FLIGHT';
  constructor(code: 'APP_DISCARDED' | 'TIMEOUT' | 'CONCURRENT_IN_FLIGHT', message: string) {
    super(message);
    this.name = 'LocalInferenceAbortError';
    this.code = code;
  }
}

/**
 * Prevents concurrent on-device runs and session contention in Chromium's On-Device Model Service.
 * If a run times out or is cancelled while Chrome's underlying promise is still unsettled,
 * the guard transitions to `lingering` and blocks subsequent runs until Chrome actually settles.
 */
export class OnDeviceExecutionGuard {
  private state: OnDeviceEngineState = 'idle';
  private listeners = new Set<(state: OnDeviceEngineState) => void>();

  getState(): OnDeviceEngineState {
    return this.state;
  }

  subscribe(listener: (state: OnDeviceEngineState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(next: OnDeviceEngineState): void {
    if (this.state !== next) {
      this.state = next;
      for (const listener of this.listeners) {
        listener(next);
      }
    }
  }

  async runExclusive<T>(
    underlyingTask: () => Promise<T>,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<T> {
    if (this.state !== 'idle') {
      throw new LocalInferenceAbortError(
        'CONCURRENT_IN_FLIGHT',
        this.state === 'lingering'
          ? 'Previous timed-out/cancelled on-device inference is still settling in Chrome. Wait until engine lock returns to idle (or reload tab) before starting another test.'
          : 'An on-device inference is already running. Concurrent on-device calls are blocked to prevent session contention.',
      );
    }

    this.setState('running');
    const guard = createAbortPromise(options.signal, options.timeoutMs);
    let underlyingSettled = false;

    const taskPromise = Promise.resolve()
      .then(() => underlyingTask())
      .finally(() => {
        underlyingSettled = true;
        this.setState('idle');
      });

    // Attach no-op rejection handler so lingering background rejection after app timeout never causes UnhandledRejection
    taskPromise.catch(() => {});

    try {
      return await Promise.race([taskPromise, guard.promise]);
    } catch (error) {
      if (!underlyingSettled) {
        this.setState('lingering');
      }
      throw error;
    } finally {
      guard.cleanup();
    }
  }
}

function createAbortPromise(
  signal: AbortSignal | undefined,
  timeoutMs: number | undefined,
): { promise: Promise<never>; cleanup: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  const promise = new Promise<never>((_, reject) => {
    if (signal?.aborted) {
      reject(
        new LocalInferenceAbortError(
          'APP_DISCARDED',
          'On-device inference cancelled by user (app-side stream stop & late result discard).',
        ),
      );
      return;
    }

    if (signal) {
      onAbort = () => {
        reject(
          new LocalInferenceAbortError(
            'APP_DISCARDED',
            'On-device inference cancelled by user (app-side stream stop & late result discard).',
          ),
        );
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }

    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      timer = setTimeout(() => {
        reject(
          new LocalInferenceAbortError(
            'TIMEOUT',
            `On-device inference timed out after ${timeoutMs} ms (fail-closed; no cloud fallback; app discarded late output).`,
          ),
        );
      }, timeoutMs);
    }
  });

  return {
    promise,
    cleanup: () => {
      if (timer !== undefined) clearTimeout(timer);
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    },
  };
}

export interface OnDeviceRunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  schemaStage?: SchemaStageId;
  initMs?: number | null;
  guard?: OnDeviceExecutionGuard;
  onChunk?: (accumulatedText: string, chunkCount: number, firstChunkMs: number) => void;
}

export async function runOnDeviceInference(
  model: Pick<GenerativeModel, 'generateContent'>,
  prompt: string,
  options: OnDeviceRunOptions = {},
): Promise<Phase0InferenceResult> {
  const trimmed = prompt.trim();
  if (!trimmed) {
    throw new Error('Prompt must not be empty.');
  }

  const execute = async (): Promise<Phase0InferenceResult> => {
    const startedAt = performance.now();
    const result = await model.generateContent(trimmed);
    const elapsedMs = Math.round(performance.now() - startedAt);
    const rawInferenceSource = result.response.inferenceSource;
    const text = result.response.text();

    return {
      requestedMode: 'ONLY_ON_DEVICE',
      actualSource: normalizeInferenceSource(rawInferenceSource),
      rawInferenceSource,
      text,
      inputChars: trimmed.length,
      outputChars: text.length,
      elapsedMs,
      firstChunkMs: null,
      initMs: options.initMs ?? null,
      timeoutMs: options.timeoutMs,
      completedAt: new Date().toISOString(),
      jsonValidation: options.schemaStage
        ? validateStageJsonOutput(options.schemaStage, text)
        : undefined,
    };
  };

  if (options.guard) {
    return options.guard.runExclusive(execute, {
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  }

  const abortGuard = createAbortPromise(options.signal, options.timeoutMs);
  try {
    return await Promise.race([execute(), abortGuard.promise]);
  } finally {
    abortGuard.cleanup();
  }
}

export async function runOnDeviceInferenceStream(
  model: Pick<GenerativeModel, 'generateContentStream'>,
  prompt: string,
  options: OnDeviceRunOptions = {},
): Promise<Phase0InferenceResult> {
  const trimmed = prompt.trim();
  if (!trimmed) {
    throw new Error('Prompt must not be empty.');
  }

  const iteratorRef: { current: AsyncIterator<unknown> | null } = { current: null };

  const execute = async (): Promise<Phase0InferenceResult> => {
    const startedAt = performance.now();
    const streamResult = await model.generateContentStream(trimmed);

    let accumulated = '';
    let chunkCount = 0;
    let firstChunkMs: number | null = null;

    const iterator = streamResult.stream[Symbol.asyncIterator]();
    iteratorRef.current = iterator;
    while (true) {
      const next = await iterator.next();
      if (next.done) break;
      chunkCount += 1;
      if (firstChunkMs === null) {
        firstChunkMs = Math.round(performance.now() - startedAt);
      }
      const chunkText = next.value.text();
      accumulated += chunkText;
      options.onChunk?.(accumulated, chunkCount, firstChunkMs);
    }

    const finalResponse = await streamResult.response;
    const elapsedMs = Math.round(performance.now() - startedAt);
    const rawInferenceSource = finalResponse.inferenceSource;
    const finalText = finalResponse.text() || accumulated;

    return {
      requestedMode: 'ONLY_ON_DEVICE',
      actualSource: normalizeInferenceSource(rawInferenceSource),
      rawInferenceSource,
      text: finalText,
      inputChars: trimmed.length,
      outputChars: finalText.length,
      elapsedMs,
      firstChunkMs,
      initMs: options.initMs ?? null,
      timeoutMs: options.timeoutMs,
      completedAt: new Date().toISOString(),
      chunkCount,
      jsonValidation: options.schemaStage
        ? validateStageJsonOutput(options.schemaStage, finalText)
        : undefined,
    };
  };

  try {
    if (options.guard) {
      return await options.guard.runExclusive(execute, {
        signal: options.signal,
        timeoutMs: options.timeoutMs,
      });
    }

    const abortGuard = createAbortPromise(options.signal, options.timeoutMs);
    try {
      return await Promise.race([execute(), abortGuard.promise]);
    } finally {
      abortGuard.cleanup();
    }
  } catch (error) {
    // Best-effort release of stream iterator on app-side cancel/timeout
    void iteratorRef.current?.return?.().catch(() => {});
    throw error;
  }
}

export function describePattern(pattern: DiagnosticPatternId): string {
  switch (pattern) {
    case 'A':
      return 'A: generateContent / no constraint';
    case 'B':
      return 'B: generateContentStream / no constraint';
    case 'C':
      return 'C: generateContent / responseConstraint';
    case 'D':
      return 'D: generateContentStream / responseConstraint';
  }
}
