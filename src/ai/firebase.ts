import { initializeApp, getApps, SDK_VERSION, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import { getAI, GoogleAIBackend, type AI } from 'firebase/ai';
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck,
} from 'firebase/app-check';
import type { FirebaseEnvStatus } from './types';

export interface FirebaseEnvInput {
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_APPCHECK_SITE_KEY?: string;
  VITE_FIREBASE_APPCHECK_DEBUG_TOKEN?: string;
}

const REQUIRED_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

export interface ParsedFirebaseEnv {
  firebaseOptions: FirebaseOptions;
  appCheckSiteKey?: string;
  appCheckDebugToken?: string | boolean;
  status: FirebaseEnvStatus;
}

function cleanEnvValue(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function isLocalhostHost(hostname: string | undefined): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

export function parseFirebaseEnv(
  env: FirebaseEnvInput,
  options: { isDev: boolean; hostname?: string },
): ParsedFirebaseEnv {
  const missingRequiredKeys: string[] = [];

  for (const key of REQUIRED_ENV_KEYS) {
    if (!cleanEnvValue(env[key])) {
      missingRequiredKeys.push(key);
    }
  }

  const appCheckSiteKey = cleanEnvValue(env.VITE_FIREBASE_APPCHECK_SITE_KEY) || undefined;
  const rawDebugToken = cleanEnvValue(env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN);

  // Security invariant S4: never enable App Check debug tokens outside local dev builds.
  let appCheckDebugToken: string | boolean | undefined;
  if (options.isDev && isLocalhostHost(options.hostname) && rawDebugToken) {
    appCheckDebugToken = rawDebugToken.toLowerCase() === 'true' ? true : rawDebugToken;
  }

  const firebaseOptions: FirebaseOptions = {
    apiKey: cleanEnvValue(env.VITE_FIREBASE_API_KEY),
    authDomain: cleanEnvValue(env.VITE_FIREBASE_AUTH_DOMAIN),
    projectId: cleanEnvValue(env.VITE_FIREBASE_PROJECT_ID),
    appId: cleanEnvValue(env.VITE_FIREBASE_APP_ID),
  };

  return {
    firebaseOptions,
    appCheckSiteKey,
    appCheckDebugToken,
    status: {
      isConfigured: missingRequiredKeys.length === 0,
      missingRequiredKeys,
      hasAppCheckSiteKey: Boolean(appCheckSiteKey),
      appCheckProvider: appCheckSiteKey ? 'ReCaptchaEnterpriseProvider' : 'none',
      appCheckDebugEnabled: Boolean(appCheckDebugToken),
      sdkVersion: SDK_VERSION,
    },
  };
}

export function getRuntimeEnv(): FirebaseEnvInput {
  return {
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
    VITE_FIREBASE_APPCHECK_SITE_KEY: import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY,
    VITE_FIREBASE_APPCHECK_DEBUG_TOKEN: import.meta.env.DEV
      ? import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN
      : undefined,
  };
}

export function getFirebaseEnvStatus(): FirebaseEnvStatus {
  const hostname = typeof window !== 'undefined' ? window.location.hostname : undefined;
  return parseFirebaseEnv(getRuntimeEnv(), {
    isDev: Boolean(import.meta.env.DEV),
    hostname,
  }).status;
}

export const LOCAL_ON_DEVICE_APP_NAME = 'secretbridge-local' as const;

interface InitializedFirebaseServices {
  app: FirebaseApp;
  ai: AI;
  appCheck?: AppCheck;
}

let cachedOnDeviceServices: InitializedFirebaseServices | null = null;
let cachedCloudServices: InitializedFirebaseServices | null = null;

function requireParsedFirebaseEnv(): ParsedFirebaseEnv {
  const hostname = typeof window !== 'undefined' ? window.location.hostname : undefined;
  const parsed = parseFirebaseEnv(getRuntimeEnv(), {
    isDev: Boolean(import.meta.env.DEV),
    hostname,
  });

  if (!parsed.status.isConfigured) {
    throw new Error(
      `Firebase Web configuration is incomplete. Missing: ${parsed.status.missingRequiredKeys.join(', ')}`,
    );
  }
  return parsed;
}

/**
 * Isolated Firebase AI initializer strictly for `ONLY_ON_DEVICE` models.
 * Uses a dedicated named app (`secretbridge-local`) WITHOUT initializing App Check so that:
 * - Unsupported browsers, initial page loads, and Local-Only Mode trigger ZERO App Check
 *   network requests, ZERO reCAPTCHA loads, and ZERO dev debug-token console emissions.
 * - Cloud inference remains strictly isolated on the default app with App Check bound.
 */
export function getOrInitOnDeviceFirebaseAI(): InitializedFirebaseServices {
  if (cachedOnDeviceServices) {
    return cachedOnDeviceServices;
  }

  const parsed = requireParsedFirebaseEnv();
  const existing = getApps().find((a) => a.name === LOCAL_ON_DEVICE_APP_NAME);
  const app = existing ?? initializeApp(parsed.firebaseOptions, LOCAL_ON_DEVICE_APP_NAME);
  const ai = getAI(app, { backend: new GoogleAIBackend() });

  cachedOnDeviceServices = { app, ai };
  return cachedOnDeviceServices;
}

/**
 * Lazy Firebase AI + App Check initializer strictly for explicitly approved `ONLY_IN_CLOUD` requests.
 * Initializes App Check (`ReCaptchaEnterpriseProvider`) BEFORE `getAI(app)` so `@firebase/ai`'s
 * `AIService` binds `this.appCheck` non-null and attaches `X-Firebase-AppCheck` to every cloud request.
 * Debug token mode is restricted to `import.meta.env.DEV && localhost` (compiled out of `dist/`).
 */
export function getOrInitCloudFirebaseAI(): InitializedFirebaseServices {
  if (cachedCloudServices) {
    return cachedCloudServices;
  }

  const parsed = requireParsedFirebaseEnv();
  const existingDefault = getApps().find((a) => a.name === '[DEFAULT]');
  const app = existingDefault ?? initializeApp(parsed.firebaseOptions);

  let appCheck: AppCheck | undefined;
  if (parsed.appCheckSiteKey) {
    if (import.meta.env.DEV && parsed.appCheckDebugToken !== undefined && typeof self !== 'undefined') {
      (self as unknown as Record<string, unknown>).FIREBASE_APPCHECK_DEBUG_TOKEN =
        parsed.appCheckDebugToken;
    }

    appCheck = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(parsed.appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });

  cachedCloudServices = { app, ai, appCheck };
  return cachedCloudServices;
}

/** Backward-compatible alias pointing to the cloud+App Check initializer. */
export const getOrInitFirebaseAI = getOrInitCloudFirebaseAI;
