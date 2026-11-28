import type { GenerativeModel } from 'firebase/ai';
import { createCloudModel } from './cloud';
import {
  checkChromePromptApiAvailability,
  createOnDeviceModel,
  createSemanticStage2Model,
} from './device';
import {
  getFirebaseEnvStatus,
  getOrInitCloudFirebaseAI,
  getOrInitOnDeviceFirebaseAI,
} from './firebase';
import type { DeviceAvailabilityStatus, FirebaseEnvStatus } from './types';

/**
 * Compile-time flag: strictly false in normal dev and production builds.
 * Only set to "1" by Playwright's dedicated mocked E2E test server.
 * Vite dead-code-eliminates the entire mock branch from production `dist/` bundles.
 */
export const IS_E2E_MOCK_BUILD = import.meta.env.VITE_E2E_MOCK === '1';

export interface E2EMockBridge {
  availability?: DeviceAvailabilityStatus;
  initDelayMs?: number;
  initError?: string;
  semanticModel?: Pick<GenerativeModel, 'initializeDeviceModel' | 'generateContentStream'>;
  localRetryModel?: Pick<GenerativeModel, 'generateContentStream'>;
  cloudModel?: Pick<GenerativeModel, 'generateContent'>;
}

function getMockBridge(): E2EMockBridge | null {
  if (!IS_E2E_MOCK_BUILD || typeof window === 'undefined') {
    return null;
  }
  return (
    (window as unknown as { __SECRETBRIDGE_E2E_MOCK__?: E2EMockBridge })
      .__SECRETBRIDGE_E2E_MOCK__ ?? null
  );
}

export function getRuntimeEnvStatus(): FirebaseEnvStatus {
  if (IS_E2E_MOCK_BUILD) {
    return {
      isConfigured: true,
      missingRequiredKeys: [],
      hasAppCheckSiteKey: true,
      appCheckProvider: 'ReCaptchaEnterpriseProvider',
      appCheckDebugEnabled: false,
      sdkVersion: '13.4.0-e2e-mock',
    };
  }
  return getFirebaseEnvStatus();
}

export async function checkRuntimeAvailability(): Promise<{
  status: DeviceAvailabilityStatus;
  detail: string;
}> {
  if (IS_E2E_MOCK_BUILD) {
    const bridge = getMockBridge();
    const status = bridge?.availability ?? 'available';
    return {
      status,
      detail: `E2E Mock availability: "${status}" (test harness only — not real Chrome inference).`,
    };
  }
  return checkChromePromptApiAvailability();
}

export function getRuntimeSemanticModel(): Pick<
  GenerativeModel,
  'initializeDeviceModel' | 'generateContentStream'
> {
  if (IS_E2E_MOCK_BUILD) {
    const bridge = getMockBridge();
    if (bridge?.semanticModel) {
      return bridge.semanticModel;
    }
    throw new Error('E2E mock semanticModel is not configured on window.__SECRETBRIDGE_E2E_MOCK__.');
  }
  const { ai } = getOrInitOnDeviceFirebaseAI();
  return createSemanticStage2Model(ai);
}

export function getRuntimeLocalRetryModel(): Pick<GenerativeModel, 'generateContentStream'> {
  if (IS_E2E_MOCK_BUILD) {
    const bridge = getMockBridge();
    if (bridge?.localRetryModel) {
      return bridge.localRetryModel;
    }
    if (bridge?.semanticModel) {
      return bridge.semanticModel;
    }
    throw new Error('E2E mock localRetryModel is not configured.');
  }
  const { ai } = getOrInitOnDeviceFirebaseAI();
  return createOnDeviceModel(ai);
}

export function getRuntimeCloudModel(): Pick<GenerativeModel, 'generateContent'> {
  if (IS_E2E_MOCK_BUILD) {
    const bridge = getMockBridge();
    if (bridge?.cloudModel) {
      return bridge.cloudModel;
    }
    throw new Error('E2E mock cloudModel is not configured.');
  }
  const { ai } = getOrInitCloudFirebaseAI();
  return createCloudModel(ai);
}
