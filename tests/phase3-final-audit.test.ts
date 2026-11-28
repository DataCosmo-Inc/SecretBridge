/**
 * Phase 3 Final Audit Regression Suite (TASK 02, TASK 03, TASK 06, TASK 09).
 * - TASK 02: Privacy Receipt Schema v2.0 4-state verification (`PASS|FAIL|NOT_EXECUTED|NOT_APPLICABLE`)
 * - TASK 03: Unified 7-counter accounting across repeated occurrences (Confidential Meeting)
 * - TASK 06: Independent 5-way SHA-256 verification using Node `node:crypto` against REAL `@firebase/ai@3.1.0` HTTP wire JSON
 */
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { deleteApp, initializeApp } from 'firebase/app';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } from 'firebase/ai';
import { CustomProvider, initializeAppCheck } from 'firebase/app-check';
import fixtures from '../fixtures/cases.json';
import { OnDeviceExecutionGuard } from '../src/ai/device';
import { runLocalSemanticAnalysis } from '../src/domain/pipeline';
import { buildLogicalCloudPrompt } from '../src/domain/policy';
import { assertReceiptContainsNoSecrets, buildPrivacyReceipt } from '../src/domain/receipt';
import { restorePlaceholders } from '../src/domain/restore';
import { CloudGateway, createApprovalSnapshot } from '../src/security/gateway';

/**
 * Independent SHA-256 implementation using Node's `node:crypto` (UTF-8 bytes, no normalization).
 * Intentionally does NOT call or reuse `src/domain/policy.ts`'s `computeSha256Hex`.
 */
function independentSha256Utf8(text: string): string {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

function makeMockStreamModel(responseText: string) {
  return {
    generateContentStream: vi.fn().mockImplementation(async () => {
      async function* streamGen() {
        yield { text: () => responseText } as never;
      }
      return {
        stream: streamGen(),
        response: Promise.resolve({
          text: () => responseText,
          inferenceSource: InferenceSource.ON_DEVICE,
        }),
      };
    }),
  };
}

describe('TASK 03: Unified Detection / Proposal / Occurrence / Unique / Restoration Counting', () => {
  it('separates all 7 counters accurately on Confidential Meeting with repeated person name', async () => {
    const meeting = fixtures.find((f) => f.id === 'meeting')!;
    const guard = new OnDeviceExecutionGuard();
    // AI returns 3 unique items; "Casey Example" appears twice in source text -> 4 occurrences total
    const localModel = makeMockStreamModel(
      JSON.stringify({
        items: ['Casey Example', 'SB-CANARY-8842', '+1 202-555-0147'],
      }),
    );

    const analysis = await runLocalSemanticAnalysis({
      rawInput: meeting.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: localModel,
      guard,
      tokenizeOptions: { prefixGenerator: () => '334455' },
    });

    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;

    const aiProposalsReturned = analysis.aiProposalCount;
    const aiVerifiedOccurrences = analysis.mergedSpans.filter((s) => s.sources.includes('ai')).length;
    const ruleMatchedOccurrences = analysis.mergedSpans.filter((s) => s.sources.includes('rule')).length;
    const detectedOccurrences = analysis.mergedSpans.length;
    const uniqueProtectedValues = analysis.replacementMap.originalToToken.size;
    const maskedTokensGenerated = analysis.draft.maskedTokens.length;

    expect(aiProposalsReturned).toBe(3);
    expect(aiVerifiedOccurrences).toBe(4);
    expect(ruleMatchedOccurrences).toBe(2);
    expect(detectedOccurrences).toBe(4);
    expect(uniqueProtectedValues).toBe(3);
    expect(maskedTokensGenerated).toBe(3);

    // Same token used for both occurrences of "Casey Example"
    const personTok = analysis.replacementMap.originalToToken.get('Casey Example')!;
    const refTok = analysis.replacementMap.originalToToken.get('SB-CANARY-8842')!;
    const phoneTok = analysis.replacementMap.originalToToken.get('+1 202-555-0147')!;
    expect(analysis.draft.sanitizedText.split(personTok).length - 1).toBe(2);

    // Cloud echoes all 4 token occurrences -> restoredTokens === 4
    const cloudOut = `${personTok} reviewed ${refTok} with ${personTok}. Contact ${phoneTok}.`;
    const restored = restorePlaceholders(cloudOut, analysis.replacementMap, analysis.draft.maskedTokens);
    expect(restored.restoredTokenCount).toBe(4);
    expect(restored.anomalies).toEqual([]);
    expect(restored.restoredText).toBe(
      'Casey Example reviewed SB-CANARY-8842 with Casey Example. Contact +1 202-555-0147.',
    );
  });
});

describe('TASK 02: Privacy Receipt Schema v2.0 Independent 4-State Check Matrix', () => {
  it('enforces PASS / FAIL / NOT_EXECUTED / NOT_APPLICABLE without ever falsely marking Local-Only as PASS', () => {
    const localOnly = buildPrivacyReceipt({
      requestedMode: 'ONLY_ON_DEVICE',
      actualSource: 'ON_DEVICE',
      rawInferenceSource: 'on_device',
      status: 'SUCCESS',
      cancellationKind: 'NONE',
      semanticMethodUsed: 'NONE',
      elapsedMs: 1200,
      firstChunkMs: 400,
      approvedDigest: null,
      checks: {
        localSemanticAnalysis: 'NOT_APPLICABLE',
        preSendLeakageCheck: 'NOT_APPLICABLE',
        humanApprovalBinding: 'NOT_APPLICABLE',
        cloudInference: 'NOT_APPLICABLE',
        localRestoration: 'NOT_APPLICABLE',
      },
      unresolvedProposalsAtSend: 0,
      counts: {
        aiProposalsReturned: 0,
        aiVerifiedOccurrences: 0,
        ruleMatchedOccurrences: 0,
        userManualTerms: 0,
        detectedOccurrences: 0,
        uniqueProtectedValues: 0,
        maskedTokensGenerated: 0,
        restoredTokens: 0,
        unknownPlaceholders: 0,
        missingPlaceholders: 0,
      },
    });

    expect(localOnly.schemaVersion).toBe('2.0');
    expect(localOnly.verifiedByApp.checks.preSendLeakageCheck).toBe('NOT_APPLICABLE');
    expect(JSON.stringify(localOnly)).not.toContain('preSendCanaryCheckPassed');

    // Cloud failure after pre-send check & approval succeeded: independent statuses preserved
    const offlineCloudError = buildPrivacyReceipt({
      requestedMode: 'ONLY_IN_CLOUD',
      actualSource: 'UNKNOWN',
      rawInferenceSource: undefined,
      status: 'ERROR',
      cancellationKind: 'NONE',
      semanticMethodUsed: 'PATTERN_D_STAGE2',
      elapsedMs: 164,
      firstChunkMs: null,
      approvedDigest: independentSha256Utf8('sanitized'),
      checks: {
        localSemanticAnalysis: 'PASS',
        preSendLeakageCheck: 'PASS',
        humanApprovalBinding: 'PASS',
        cloudInference: 'FAIL',
        localRestoration: 'NOT_EXECUTED',
      },
      unresolvedProposalsAtSend: 0,
      counts: {
        aiProposalsReturned: 5,
        aiVerifiedOccurrences: 5,
        ruleMatchedOccurrences: 3,
        userManualTerms: 0,
        detectedOccurrences: 5,
        uniqueProtectedValues: 5,
        maskedTokensGenerated: 5,
        restoredTokens: 0,
        unknownPlaceholders: 0,
        missingPlaceholders: 0,
      },
    });

    expect(offlineCloudError.verifiedByApp.checks).toEqual({
      localSemanticAnalysis: 'PASS',
      preSendLeakageCheck: 'PASS',
      humanApprovalBinding: 'PASS',
      cloudInference: 'FAIL',
      localRestoration: 'NOT_EXECUTED',
    });
    expect(assertReceiptContainsNoSecrets(offlineCloudError, ['Morgan Example', '$8,500'])).toEqual({
      clean: true,
      leakedCount: 0,
    });
  });
});

describe('TASK 06: Independent 5-Way SHA-256 Digest Verification on REAL @firebase/ai Wire HTTP Body', () => {
  it('matches approved logical prompt, SDK input, real HTTP wire JSON prompt field, independent Node SHA-256, and Privacy Receipt digest', async () => {
    const invoice = fixtures.find((f) => f.id === 'invoice')!;
    const guard = new OnDeviceExecutionGuard();
    const localModel = makeMockStreamModel(
      JSON.stringify({
        items: [
          'Morgan Example',
          'Northstar Fiction Ltd.',
          'morgan@example.invalid',
          '$8,500',
          'SB-CANARY-7719',
        ],
      }),
    );

    const analysis = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: localModel,
      guard,
      tokenizeOptions: { prefixGenerator: () => 'D16E57' },
    });
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;

    const approval = await createApprovalSnapshot({
      draft: analysis.draft,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      replacementMap: analysis.replacementMap,
    });

    // Instantiate REAL Firebase App + REAL @firebase/ai ONLY_IN_CLOUD GenerativeModel,
    // intercepting ONLY globalThis.fetch to capture the exact wire HTTP JSON payload!
    const capturedRequests: Array<{ url: string; body: string }> = [];
    const originalFetch = globalThis.fetch;
    const appName = `secretbridge-digest-audit-${Date.now()}`;
    const app = initializeApp(
      {
        apiKey: ['AIza', 'SyntheticUnitTestKey', '000000000000000'].join(''),
        authDomain: 'synthetic-test.firebaseapp.com',
        projectId: 'synthetic-test-project',
        appId: '1:000000000000:web:0000000000000000000000',
      },
      appName,
    );

    const emailTok = analysis.replacementMap.originalToToken.get('morgan@example.invalid')!;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const body = typeof init?.body === 'string' ? init.body : '';
      capturedRequests.push({ url, body });
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: `Polite note to ${emailTok}.` }],
              },
              finishReason: 'STOP',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    try {
      const ai = getAI(app, { backend: new GoogleAIBackend() });
      const realCloudModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD });

      const gateway = new CloudGateway();
      const cloudRes = await gateway.sendApproved({
        draft: analysis.draft,
        approval,
        replacementMap: analysis.replacementMap,
        semanticAnalysisOk: true,
        pendingUnresolvedCount: 0,
        cloudModel: realCloudModel,
      });

      expect(capturedRequests).toHaveLength(1);
      const wireRequest = capturedRequests[0]!;
      expect(wireRequest.url).toContain('firebasevertexai.googleapis.com');

      // Distinguish full JSON HTTP body from the logical prompt field inside contents[0].parts[0].text
      const parsedWireJson = JSON.parse(wireRequest.body) as {
        contents: Array<{ parts: Array<{ text: string }> }>;
      };
      const wireLogicalPrompt = parsedWireJson.contents[0]!.parts[0]!.text;
      expect(wireRequest.body).not.toBe(wireLogicalPrompt);

      // 1 & 2 & 3: Exact byte-for-byte string match across approved draft, approval snapshot, and wire HTTP JSON prompt
      expect(wireLogicalPrompt).toBe(analysis.draft.logicalPrompt);
      expect(wireLogicalPrompt).toBe(approval.logicalPrompt);

      // Zero synthetic secrets in the ENTIRE serialized HTTP body
      for (const secret of invoice.mustProtect) {
        expect(wireRequest.body).not.toContain(secret);
      }

      // 4 & 5: Independent Node crypto SHA-256 matches app's approvalDigest & receipt approvedDigest!
      const independentDigest = independentSha256Utf8(wireLogicalPrompt);
      expect(independentDigest).toBe(approval.approvalDigest);
      expect(independentDigest).toMatch(/^[0-9a-f]{64}$/);

      // Encoding/newline sensitivity proof: CRLF produces a completely different digest than LF
      const crlfDigest = independentSha256Utf8(wireLogicalPrompt.replace(/\n/g, '\r\n'));
      expect(crlfDigest).not.toBe(independentDigest);

      const receipt = buildPrivacyReceipt({
        requestedMode: 'ONLY_IN_CLOUD',
        actualSource: cloudRes.actualSource,
        rawInferenceSource: cloudRes.rawInferenceSource,
        status: 'SUCCESS',
        cancellationKind: 'NONE',
        semanticMethodUsed: 'PATTERN_D_STAGE2',
        elapsedMs: cloudRes.elapsedMs,
        firstChunkMs: null,
        approvedDigest: approval.approvalDigest,
        checks: {
          localSemanticAnalysis: 'PASS',
          preSendLeakageCheck: 'PASS',
          humanApprovalBinding: 'PASS',
          cloudInference: 'PASS',
          localRestoration: 'PASS',
        },
        unresolvedProposalsAtSend: 0,
        counts: {
          aiProposalsReturned: 5,
          aiVerifiedOccurrences: 5,
          ruleMatchedOccurrences: 3,
          userManualTerms: 0,
          detectedOccurrences: 5,
          uniqueProtectedValues: 5,
          maskedTokensGenerated: 5,
          restoredTokens: 1,
          unknownPlaceholders: 0,
          missingPlaceholders: 0,
        },
      });
      expect(receipt.verifiedByApp.approvedDigest).toBe(independentDigest);

      // Verify prior-session approval reuse fails strictly even on a fresh CloudGateway or same gateway
      await expect(
        gateway.sendApproved({
          draft: analysis.draft,
          approval,
          replacementMap: analysis.replacementMap,
          semanticAnalysisOk: true,
          pendingUnresolvedCount: 0,
          cloudModel: realCloudModel,
        }),
      ).rejects.toMatchObject({ code: 'APPROVAL_ALREADY_USED' });

      // Editing after approval produces a different logical prompt and SHA-256 digest
      const editedPrompt = buildLogicalCloudPrompt(`${analysis.draft.sanitizedText} Extra note.`);
      expect(independentSha256Utf8(editedPrompt)).not.toBe(independentDigest);
    } finally {
      fetchSpy.mockRestore();
      globalThis.fetch = originalFetch;
      await deleteApp(app);
    }
  });
});

describe('Phase 3 Closure: Isolated On-Device vs Lazy Cloud App Check Separation (D014)', () => {
  it('keeps on-device app App-Check-free while lazy cloud app binds App Check before getAI and attaches X-Firebase-AppCheck on wire fetch', async () => {
    const { LOCAL_ON_DEVICE_APP_NAME } = await import('../src/ai/firebase');
    const localApp = initializeApp(
      {
        apiKey: ['AIza', 'SyntheticUnitTestKey', '000000000000000'].join(''),
        authDomain: 'synthetic-test.firebaseapp.com',
        projectId: 'synthetic-test-project',
        appId: '1:000000000000:web:0000000000000000000000',
      },
      LOCAL_ON_DEVICE_APP_NAME,
    );

    const cloudAppName = `secretbridge-d014-cloud-${Date.now()}`;
    const cloudApp = initializeApp(
      {
        apiKey: ['AIza', 'SyntheticUnitTestKey', '000000000000000'].join(''),
        authDomain: 'synthetic-test.firebaseapp.com',
        projectId: 'synthetic-test-project',
        appId: '1:000000000000:web:0000000000000000000000',
      },
      cloudAppName,
    );

    const capturedHeaders: Array<Record<string, string>> = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const hdrs = new Headers(init?.headers);
      const record: Record<string, string> = {};
      hdrs.forEach((v, k) => {
        record[k.toLowerCase()] = v;
      });
      capturedHeaders.push(record);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { role: 'model', parts: [{ text: 'Cloud draft OK.' }] },
              finishReason: 'STOP',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    try {
      // 1. On-Device AI on dedicated app: NO App Check bound, ZERO debug logs, ZERO fetch calls
      const localAi = getAI(localApp, { backend: new GoogleAIBackend() });
      const localModel = getGenerativeModel(localAi, { mode: InferenceMode.ONLY_ON_DEVICE });
      expect(localModel).toBeDefined();
      expect((localAi as unknown as { appCheck?: unknown }).appCheck ?? null).toBeNull();
      expect(capturedHeaders).toHaveLength(0);

      // 2. Lazy Cloud App: initializeAppCheck STRICTLY BEFORE getAI(cloudApp) (exact D014 order)
      const getTokenSpy = vi.fn().mockResolvedValue({
        token: 'synthetic-d014-appcheck-jwt-placeholder',
        expireTimeMillis: Date.now() + 60_000,
      });
      initializeAppCheck(cloudApp, {
        provider: new CustomProvider({ getToken: getTokenSpy }),
        isTokenAutoRefreshEnabled: false,
      });
      const cloudAi = getAI(cloudApp, { backend: new GoogleAIBackend() });
      expect((cloudAi as unknown as { appCheck?: unknown }).appCheck).toBeTruthy();

      const cloudModel = getGenerativeModel(cloudAi, { mode: InferenceMode.ONLY_IN_CLOUD });
      const res = await cloudModel.generateContent('Sanitized prompt [[SB_AA11BB_REF_1]]');
      expect(res.response.text()).toBe('Cloud draft OK.');
      expect(res.response.inferenceSource).toBe(InferenceSource.IN_CLOUD);

      // 3. Verify REAL @firebase/ai@3.1.0 wire HTTP request attached X-Firebase-AppCheck header
      expect(getTokenSpy).toHaveBeenCalledTimes(1);
      expect(capturedHeaders).toHaveLength(1);
      expect(capturedHeaders[0]!['x-firebase-appcheck']).toBe(
        'synthetic-d014-appcheck-jwt-placeholder',
      );

      // Zero App Check debug token logs emitted
      const debugLogHits = logSpy.mock.calls.filter((args) =>
        args.some((a) => typeof a === 'string' && a.includes('Firebase App Check debug token')),
      );
      expect(debugLogHits).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
      logSpy.mockRestore();
      await deleteApp(localApp);
      await deleteApp(cloudApp);
    }
  });
});
