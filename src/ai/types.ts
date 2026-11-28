export type Phase0InferenceMode = 'ONLY_ON_DEVICE' | 'ONLY_IN_CLOUD';

export type NormalizedInferenceSource = 'ON_DEVICE' | 'IN_CLOUD' | 'UNKNOWN';

export type DeviceAvailabilityStatus =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable'
  | 'unsupported-api'
  | 'error';

export type DiagnosticPatternId = 'A' | 'B' | 'C' | 'D';

export type SchemaStageId = 'stage1-minimal' | 'stage2-string-array' | 'stage3-typed-spans';

export type OnDeviceEngineState = 'idle' | 'running' | 'lingering';

export interface FirebaseEnvStatus {
  isConfigured: boolean;
  missingRequiredKeys: string[];
  hasAppCheckSiteKey: boolean;
  appCheckProvider: 'ReCaptchaEnterpriseProvider' | 'none';
  appCheckDebugEnabled: boolean;
  sdkVersion: string;
}

export interface JsonValidationOutcome {
  validStrict: boolean;
  validAfterFenceStrip: boolean;
  reason?: string;
}

export interface Phase0InferenceResult {
  requestedMode: Phase0InferenceMode;
  actualSource: NormalizedInferenceSource;
  rawInferenceSource: string | undefined;
  text: string;
  inputChars: number;
  outputChars: number;
  elapsedMs: number;
  firstChunkMs?: number | null;
  initMs?: number | null;
  timeoutMs?: number;
  completedAt: string;
  chunkCount?: number;
  jsonValidation?: JsonValidationOutcome;
}

export interface Phase0InferenceError {
  requestedMode: Phase0InferenceMode;
  errorName: string;
  message: string;
  code?: string;
  elapsedMs: number;
  timeoutMs?: number;
  failedAt: string;
}

export interface DiagnosticRunRecord {
  id: number;
  label: string;
  pattern?: DiagnosticPatternId;
  schemaStage?: SchemaStageId;
  requestedMode: Phase0InferenceMode;
  navigatorOnline: boolean;
  initMs: number | null;
  timeoutMs: number | null;
  firstChunkMs: number | null;
  inputChars: number;
  outputChars: number;
  elapsedMs: number;
  actualSource: NormalizedInferenceSource | 'ERROR';
  jsonValid: string;
  status: 'SUCCESS' | 'ERROR' | 'APP_DISCARDED' | 'TIMEOUT';
  errorName?: string;
  detail?: string;
}

export function normalizeInferenceSource(raw: unknown): NormalizedInferenceSource {
  if (typeof raw !== 'string') {
    return 'UNKNOWN';
  }
  const normalized = raw.trim().toUpperCase();
  if (normalized === 'ON_DEVICE' || normalized === 'IN_CLOUD') {
    return normalized;
  }
  return 'UNKNOWN';
}
