import { describe, expect, it, vi } from 'vitest';
import { InferenceMode, InferenceSource, type AI, type GenerativeModel } from 'firebase/ai';
import { normalizeInferenceSource } from '../src/ai/types';
import { parseFirebaseEnv } from '../src/ai/firebase';
import {
  createConstrainedOnDeviceModel,
  createOnDeviceModel,
  createUnsupportedOnDeviceModel,
  OnDeviceExecutionGuard,
  runOnDeviceInference,
  runOnDeviceInferenceStream,
  SCHEMA_STAGES,
  TEXT_ONLY_CREATE_OPTIONS,
  TEXT_ONLY_ON_DEVICE_PARAMS,
  UNSUPPORTED_ON_DEVICE_PARAMS,
  validateStageJsonOutput,
} from '../src/ai/device';
import { createCloudModel, runCloudInference } from '../src/ai/cloud';

describe('Phase 0 inference source normalization', () => {
  it('normalizes SDK lowercase and uppercase values accurately', () => {
    expect(normalizeInferenceSource(InferenceSource.ON_DEVICE)).toBe('ON_DEVICE');
    expect(normalizeInferenceSource(InferenceSource.IN_CLOUD)).toBe('IN_CLOUD');
    expect(normalizeInferenceSource('ON_DEVICE')).toBe('ON_DEVICE');
    expect(normalizeInferenceSource('IN_CLOUD')).toBe('IN_CLOUD');
  });

  it('returns UNKNOWN when inferenceSource is absent or unrecognized', () => {
    expect(normalizeInferenceSource(undefined)).toBe('UNKNOWN');
    expect(normalizeInferenceSource(null)).toBe('UNKNOWN');
    expect(normalizeInferenceSource('')).toBe('UNKNOWN');
    expect(normalizeInferenceSource('hybrid')).toBe('UNKNOWN');
  });
});

describe('Phase 0 Firebase environment configuration', () => {
  it('reports missing required keys when env is empty', () => {
    const parsed = parseFirebaseEnv({}, { isDev: true, hostname: 'localhost' });
    expect(parsed.status.isConfigured).toBe(false);
    expect(parsed.status.missingRequiredKeys).toEqual([
      'VITE_FIREBASE_API_KEY',
      'VITE_FIREBASE_AUTH_DOMAIN',
      'VITE_FIREBASE_PROJECT_ID',
      'VITE_FIREBASE_APP_ID',
    ]);
    expect(parsed.status.hasAppCheckSiteKey).toBe(false);
    expect(parsed.status.appCheckProvider).toBe('none');
    expect(parsed.status.appCheckDebugEnabled).toBe(false);
  });

  it('disables App Check debug token in production builds even if env var is set', () => {
    const parsed = parseFirebaseEnv(
      {
        VITE_FIREBASE_API_KEY: 'synthetic-key',
        VITE_FIREBASE_AUTH_DOMAIN: 'synthetic.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'synthetic-project',
        VITE_FIREBASE_APP_ID: '1:000:web:synthetic',
        VITE_FIREBASE_APPCHECK_SITE_KEY: 'synthetic-site-key',
        VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: 'true',
      },
      { isDev: false, hostname: 'localhost' },
    );

    expect(parsed.status.isConfigured).toBe(true);
    expect(parsed.status.hasAppCheckSiteKey).toBe(true);
    expect(parsed.status.appCheckProvider).toBe('ReCaptchaEnterpriseProvider');
    expect(parsed.status.appCheckDebugEnabled).toBe(false);
    expect(parsed.appCheckDebugToken).toBeUndefined();
  });

  it('allows App Check debug token only in dev builds on localhost', () => {
    const localDev = parseFirebaseEnv(
      {
        VITE_FIREBASE_API_KEY: 'synthetic-key',
        VITE_FIREBASE_AUTH_DOMAIN: 'synthetic.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'synthetic-project',
        VITE_FIREBASE_APP_ID: '1:000:web:synthetic',
        VITE_FIREBASE_APPCHECK_SITE_KEY: 'synthetic-site-key',
        VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: 'true',
      },
      { isDev: true, hostname: 'localhost' },
    );
    expect(localDev.status.appCheckDebugEnabled).toBe(true);
    expect(localDev.appCheckDebugToken).toBe(true);

    const nonLocalDev = parseFirebaseEnv(
      {
        VITE_FIREBASE_API_KEY: 'synthetic-key',
        VITE_FIREBASE_AUTH_DOMAIN: 'synthetic.firebaseapp.com',
        VITE_FIREBASE_PROJECT_ID: 'synthetic-project',
        VITE_FIREBASE_APP_ID: '1:000:web:synthetic',
        VITE_FIREBASE_APPCHECK_SITE_KEY: 'synthetic-site-key',
        VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: 'true',
      },
      { isDev: true, hostname: 'example.com' },
    );
    expect(nonLocalDev.status.appCheckDebugEnabled).toBe(false);
  });
});

describe('Phase 0 strict mode separation and A/B/C/D model factories', () => {
  it('creates all on-device diagnostic models strictly with ONLY_ON_DEVICE and identical createOptions', () => {
    const fakeAi = {} as AI;
    const fakeModel = {} as GenerativeModel;
    const factory = vi.fn(() => fakeModel);

    expect(createOnDeviceModel(fakeAi, factory)).toBe(fakeModel);
    expect(factory).toHaveBeenLastCalledWith(fakeAi, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: TEXT_ONLY_ON_DEVICE_PARAMS,
    });

    expect(createConstrainedOnDeviceModel(fakeAi, 'stage1-minimal', factory)).toBe(fakeModel);
    expect(factory).toHaveBeenLastCalledWith(fakeAi, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: {
        createOptions: TEXT_ONLY_CREATE_OPTIONS,
        promptOptions: {
          responseConstraint: SCHEMA_STAGES['stage1-minimal'].schema,
        },
      },
    });

    expect(createUnsupportedOnDeviceModel(fakeAi, factory)).toBe(fakeModel);
    expect(factory).toHaveBeenLastCalledWith(fakeAi, {
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: UNSUPPORTED_ON_DEVICE_PARAMS,
    });
  });

  it('creates cloud model strictly with ONLY_IN_CLOUD and SDK default model', () => {
    const fakeAi = {} as AI;
    const fakeModel = {} as GenerativeModel;
    const factory = vi.fn(() => fakeModel);

    const created = createCloudModel(fakeAi, factory);
    expect(created).toBe(fakeModel);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith(fakeAi, {
      mode: InferenceMode.ONLY_IN_CLOUD,
    });
  });

  it('records actual inferenceSource or UNKNOWN without guessing on device inference', async () => {
    const model = {
      generateContent: vi.fn().mockResolvedValue({
        response: {
          text: () => '{"ok":true,"label":"sensitive"}',
          inferenceSource: InferenceSource.ON_DEVICE,
        },
      }),
    };

    const result = await runOnDeviceInference(model, 'Classify text', {
      schemaStage: 'stage1-minimal',
    });
    expect(result.requestedMode).toBe('ONLY_ON_DEVICE');
    expect(result.actualSource).toBe('ON_DEVICE');
    expect(result.jsonValidation?.validStrict).toBe(true);
    expect(result.firstChunkMs).toBeNull();

    const missingSourceModel = {
      generateContent: vi.fn().mockResolvedValue({
        response: {
          text: () => 'Synthetic output',
          inferenceSource: undefined,
        },
      }),
    };
    const unknownResult = await runOnDeviceInference(missingSourceModel, 'Hello');
    expect(unknownResult.actualSource).toBe('UNKNOWN');
  });

  it('streams on-device structured JSON, tracks TTFT, and validates stage schemas', async () => {
    async function* makeStream() {
      yield { text: () => '{"spans":[' } as never;
      yield { text: () => '{"text":"Morgan Example","kind":"person"}]}' } as never;
    }
    const model = {
      generateContentStream: vi.fn().mockResolvedValue({
        stream: makeStream(),
        response: Promise.resolve({
          text: () => '{"spans":[{"text":"Morgan Example","kind":"person"}]}',
          inferenceSource: InferenceSource.ON_DEVICE,
        }),
      }),
    };

    const chunks: number[] = [];
    const result = await runOnDeviceInferenceStream(model, 'Draft email to Morgan Example', {
      schemaStage: 'stage3-typed-spans',
      onChunk: (_text, count) => chunks.push(count),
    });

    expect(chunks).toEqual([1, 2]);
    expect(result.actualSource).toBe('ON_DEVICE');
    expect(result.jsonValidation?.validStrict).toBe(true);
    expect(result.firstChunkMs).not.toBeNull();
    expect(result.chunkCount).toBe(2);
  });

  it('validates strict JSON vs markdown-fenced JSON vs invalid payloads across all 3 stages', () => {
    expect(validateStageJsonOutput('stage1-minimal', '{"ok":true,"label":"sensitive"}')).toEqual({
      validStrict: true,
      validAfterFenceStrip: true,
    });
    expect(
      validateStageJsonOutput('stage2-string-array', '```json\n{"items":["Morgan Example"]}\n```'),
    ).toMatchObject({
      validStrict: false,
      validAfterFenceStrip: true,
    });
    expect(
      validateStageJsonOutput('stage3-typed-spans', '{"spans":[{"text":"x","kind":"bogus"}]}'),
    ).toMatchObject({
      validStrict: false,
      validAfterFenceStrip: false,
    });
  });

  it('blocks concurrent runs while a previous timed-out run is still lingering, then unlocks on settlement', async () => {
    const guard = new OnDeviceExecutionGuard();
    let resolveLingering!: (value: string) => void;
    const lingeringPromise = new Promise<string>((resolve) => {
      resolveLingering = resolve;
    });

    await expect(
      guard.runExclusive(() => lingeringPromise, { timeoutMs: 15 }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });

    expect(guard.getState()).toBe('lingering');

    await expect(guard.runExclusive(async () => 'second')).rejects.toMatchObject({
      code: 'CONCURRENT_IN_FLIGHT',
    });

    resolveLingering('late-ignored-result');
    await Promise.resolve();
    await Promise.resolve();

    expect(guard.getState()).toBe('idle');
    await expect(guard.runExclusive(async () => 'clean-next')).resolves.toBe('clean-next');
  });

  it('fails closed on AbortSignal during on-device stream without fallback', async () => {
    const neverResolvingModel = {
      generateContentStream: vi.fn(() => new Promise<never>(() => {})),
    };

    const controller = new AbortController();
    controller.abort();
    await expect(
      runOnDeviceInferenceStream(neverResolvingModel, 'Hello', { signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'APP_DISCARDED' });
  });

  it('blocks cloud inference without explicit approval or with empty prompt', async () => {
    const generateContent = vi.fn();
    const model = { generateContent };

    await expect(runCloudInference(model, 'Sanitized text', false)).rejects.toThrow(
      /Explicit user approval/i,
    );
    await expect(runCloudInference(model, '   ', true)).rejects.toThrow(/must not be empty/i);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('executes cloud inference when approved and reports IN_CLOUD source', async () => {
    const model = {
      generateContent: vi.fn().mockResolvedValue({
        response: {
          text: () => 'Dear [PERSON_1], this is a reminder.',
          inferenceSource: InferenceSource.IN_CLOUD,
        },
      }),
    };

    const result = await runCloudInference(model, 'Draft email to [PERSON_1]', true);
    expect(result.requestedMode).toBe('ONLY_IN_CLOUD');
    expect(result.actualSource).toBe('IN_CLOUD');
    expect(result.text).toBe('Dear [PERSON_1], this is a reminder.');
  });
});
