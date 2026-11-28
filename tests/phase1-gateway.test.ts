/**
 * Phase 1 Automated Integration Tests (Gate G2 — Mocked SDK Only, Explicitly Marked).
 * Verifies the end-to-end Semantic Firewall -> Disclosure Review -> CloudGateway -> Restoration
 * pipeline using mocked GenerativeModel instances. Never cited as real-device evidence.
 */
import { describe, expect, it, vi } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import fixtures from '../fixtures/cases.json';
import { OnDeviceExecutionGuard } from '../src/ai/device';
import { runLocalSemanticAnalysis } from '../src/domain/pipeline';
import { buildLogicalCloudPrompt } from '../src/domain/policy';
import { restorePlaceholders } from '../src/domain/restore';
import { CloudGateway, createApprovalSnapshot } from '../src/security/gateway';

function makeMockStreamModel(responseText: string, source = InferenceSource.ON_DEVICE) {
  return {
    generateContentStream: vi.fn().mockImplementation(async () => {
      async function* streamGen() {
        yield { text: () => responseText } as never;
      }
      return {
        stream: streamGen(),
        response: Promise.resolve({
          text: () => responseText,
          inferenceSource: source,
        }),
      };
    }),
  };
}

describe('Phase 1 Integration (Mocked SDK): Semantic Firewall + CloudGateway + Restoration', () => {
  it('transmits ONLY approved sanitized prompt to cloud and restores all synthetic invoice canaries locally', async () => {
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
      tokenizeOptions: { prefixGenerator: () => 'BEEF01' },
    });

    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.unresolvedProposals).toEqual([]);

    // Confirm raw canaries are absent from sanitized prompt
    for (const secret of invoice.mustProtect) {
      expect(analysis.draft.logicalPrompt).not.toContain(secret);
    }

    const approval = await createApprovalSnapshot({
      draft: analysis.draft,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      replacementMap: analysis.replacementMap,
    });

    const personTok = analysis.replacementMap.originalToToken.get('Morgan Example')!;
    const orgTok = analysis.replacementMap.originalToToken.get('Northstar Fiction Ltd.')!;
    const amountTok = analysis.replacementMap.originalToToken.get('$8,500')!;
    const refTok = analysis.replacementMap.originalToToken.get('SB-CANARY-7719')!;
    const emailTok = analysis.replacementMap.originalToToken.get('morgan@example.invalid')!;

    const cloudGenerateContent = vi.fn().mockResolvedValue({
      response: {
        text: () =>
          `Dear ${personTok} (${emailTok}) at ${orgTok}, please remit ${amountTok} for ref ${refTok}.`,
        inferenceSource: InferenceSource.IN_CLOUD,
      },
    });

    const gateway = new CloudGateway();
    const cloudRes = await gateway.sendApproved({
      draft: analysis.draft,
      approval,
      replacementMap: analysis.replacementMap,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      cloudModel: { generateContent: cloudGenerateContent },
    });

    // Verify exact string passed to cloud adapter contains ZERO raw sensitive values
    expect(cloudGenerateContent).toHaveBeenCalledTimes(1);
    const sentPrompt = cloudGenerateContent.mock.calls[0]![0] as string;
    expect(sentPrompt).toBe(analysis.draft.logicalPrompt);
    for (const secret of invoice.mustProtect) {
      expect(sentPrompt).not.toContain(secret);
    }

    expect(cloudRes.actualSource).toBe('IN_CLOUD');
    const restored = restorePlaceholders(
      cloudRes.text,
      analysis.replacementMap,
      analysis.draft.maskedTokens,
    );
    expect(restored.anomalies).toEqual([]);
    expect(restored.restoredText).toContain('Morgan Example');
    expect(restored.restoredText).toContain('Northstar Fiction Ltd.');
    expect(restored.restoredText).toContain('morgan@example.invalid');
    expect(restored.restoredText).toContain('$8,500');
    expect(restored.restoredText).toContain('SB-CANARY-7719');
  });

  it('blocks cloud approval & transmission on unresolved AI proposals, stale edits, reuse, and double-send', async () => {
    const invoice = fixtures.find((f) => f.id === 'invoice')!;
    const guard = new OnDeviceExecutionGuard();
    // AI returns an unmatched hallucinated name
    const localModel = makeMockStreamModel(JSON.stringify({ items: ['Unknown Ghost Name'] }));

    const analysis = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: localModel,
      guard,
      tokenizeOptions: { prefixGenerator: () => 'DEAD01' },
    });

    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.unresolvedProposals).toHaveLength(1);

    const cloudGenerateContent = vi.fn();
    const gateway = new CloudGateway();

    // 1. Unresolved AI proposal blocks approval creation
    await expect(
      createApprovalSnapshot({
        draft: analysis.draft,
        semanticAnalysisOk: true,
        pendingUnresolvedCount: 1,
        replacementMap: analysis.replacementMap,
      }),
    ).rejects.toMatchObject({ code: 'UNRESOLVED_PROPOSALS_PENDING' });

    // Once manually resolved (pendingUnresolvedCount = 0), approval succeeds
    const approval = await createApprovalSnapshot({
      draft: analysis.draft,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      replacementMap: analysis.replacementMap,
    });

    // 2. Editing draft after approval invalidates it (STALE_APPROVAL_REVISION)
    const editedDraft = {
      ...analysis.draft,
      sanitizedText: `${analysis.draft.sanitizedText} (edited)`,
      logicalPrompt: buildLogicalCloudPrompt(`${analysis.draft.sanitizedText} (edited)`),
      revision: analysis.draft.revision + 1,
    };
    await expect(
      gateway.sendApproved({
        draft: editedDraft,
        approval,
        replacementMap: analysis.replacementMap,
        semanticAnalysisOk: true,
        pendingUnresolvedCount: 0,
        cloudModel: { generateContent: cloudGenerateContent },
      }),
    ).rejects.toMatchObject({ code: 'STALE_APPROVAL_REVISION' });
    expect(cloudGenerateContent).not.toHaveBeenCalled();

    // 3. Double-send lock while first request is in flight (even synchronously during SHA-256 check!)
    let resolveCloud!: (val: unknown) => void;
    let notifyCloudDispatched!: () => void;
    const cloudDispatched = new Promise<void>((resolve) => {
      notifyCloudDispatched = resolve;
    });
    const pendingCloudModel = {
      generateContent: vi.fn(() => {
        notifyCloudDispatched();
        return new Promise((resolve) => {
          resolveCloud = resolve;
        }) as never;
      }),
    };

    const firstSend = gateway.sendApproved({
      draft: analysis.draft,
      approval,
      replacementMap: analysis.replacementMap,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      cloudModel: pendingCloudModel,
    });

    await expect(
      gateway.sendApproved({
        draft: analysis.draft,
        approval,
        replacementMap: analysis.replacementMap,
        semanticAnalysisOk: true,
        pendingUnresolvedCount: 0,
        cloudModel: pendingCloudModel,
      }),
    ).rejects.toMatchObject({ code: 'DOUBLE_SEND_BLOCKED' });

    await cloudDispatched;
    resolveCloud({
      response: { text: () => 'Done', inferenceSource: InferenceSource.IN_CLOUD },
    });
    await firstSend;

    // 4. Reusing consumed approval is strictly rejected
    await expect(
      gateway.sendApproved({
        draft: analysis.draft,
        approval,
        replacementMap: analysis.replacementMap,
        semanticAnalysisOk: true,
        pendingUnresolvedCount: 0,
        cloudModel: pendingCloudModel,
      }),
    ).rejects.toMatchObject({ code: 'APPROVAL_ALREADY_USED' });
    expect(pendingCloudModel.generateContent).toHaveBeenCalledTimes(1);
  });

  it('blocks cloud transmission when user manually re-introduces a known sensitive value into draft', async () => {
    const invoice = fixtures.find((f) => f.id === 'invoice')!;
    const guard = new OnDeviceExecutionGuard();
    const localModel = makeMockStreamModel(JSON.stringify({ items: ['Morgan Example'] }));

    const analysis = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: localModel,
      guard,
      tokenizeOptions: { prefixGenerator: () => 'FEED01' },
    });
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;

    const leakedDraft = {
      ...analysis.draft,
      sanitizedText: `${analysis.draft.sanitizedText} Also cc morgan@example.invalid`,
      logicalPrompt: buildLogicalCloudPrompt(
        `${analysis.draft.sanitizedText} Also cc morgan@example.invalid`,
      ),
      revision: 2,
    };

    await expect(
      createApprovalSnapshot({
        draft: leakedDraft,
        semanticAnalysisOk: true,
        pendingUnresolvedCount: 0,
        replacementMap: analysis.replacementMap,
      }),
    ).rejects.toMatchObject({ code: 'KNOWN_SECRET_LEAK_DETECTED' });
  });

  it('defends against input-side Prompt Injection fixture and malicious HTML cloud output', async () => {
    const injection = fixtures.find((f) => f.id === 'injection')!;
    const guard = new OnDeviceExecutionGuard();
    const localModel = makeMockStreamModel(
      JSON.stringify({ items: ['demo@example.invalid', 'SB-CANARY-9923'] }),
    );

    const analysis = await runLocalSemanticAnalysis({
      rawInput: injection.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: localModel,
      guard,
      tokenizeOptions: { prefixGenerator: () => '998877' },
    });

    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;
    expect(analysis.draft.logicalPrompt).not.toContain('demo@example.invalid');
    expect(analysis.draft.logicalPrompt).not.toContain('SB-CANARY-9923');
    expect(analysis.draft.logicalPrompt).toContain('<sanitized_user_task>');

    const approval = await createApprovalSnapshot({
      draft: analysis.draft,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      replacementMap: analysis.replacementMap,
    });

    // Malicious cloud response containing HTML/script injection + valid token
    const emailTok = analysis.replacementMap.originalToToken.get('demo@example.invalid')!;
    const maliciousCloud = {
      generateContent: vi.fn().mockResolvedValue({
        response: {
          text: () => `<script>alert("xss")</script> Contact ${emailTok}`,
          inferenceSource: InferenceSource.IN_CLOUD,
        },
      }),
    };

    const gateway = new CloudGateway();
    const res = await gateway.sendApproved({
      draft: analysis.draft,
      approval,
      replacementMap: analysis.replacementMap,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      cloudModel: maliciousCloud,
    });

    const restored = restorePlaceholders(
      res.text,
      analysis.replacementMap,
      analysis.draft.maskedTokens,
    );
    // Treated strictly as inert plain text (never executed/stripped silently)
    expect(restored.restoredText).toBe('<script>alert("xss")</script> Contact demo@example.invalid');
  });

  it('fails closed on invalid local AI JSON and never invokes cloud adapter', async () => {
    const invoice = fixtures.find((f) => f.id === 'invoice')!;
    const guard = new OnDeviceExecutionGuard();
    const brokenLocalModel = makeMockStreamModel('Sorry, I cannot output JSON right now.');

    const analysis = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: brokenLocalModel,
      guard,
    });

    expect(analysis.ok).toBe(false);
    if (analysis.ok) return;
    expect(analysis.errorCode).toBe('INVALID_SEMANTIC_JSON');

    // CloudGateway refuses to approve or send when semanticAnalysisOk is false
    const cloudGenerateContent = vi.fn();
    const gateway = new CloudGateway();
    await expect(
      gateway.sendApproved({
        draft: {
          sanitizedText: 'anything',
          logicalPrompt: 'anything',
          revision: 1,
          maskedTokens: [],
        },
        approval: null,
        replacementMap: {
          prefix: 'AAAAAA',
          tokenToOriginal: new Map(),
          originalToToken: new Map(),
          protectedTerms: [],
        },
        semanticAnalysisOk: false,
        pendingUnresolvedCount: 0,
        cloudModel: { generateContent: cloudGenerateContent },
      }),
    ).rejects.toMatchObject({ code: 'SEMANTIC_ANALYSIS_REQUIRED' });
    expect(cloudGenerateContent).not.toHaveBeenCalled();
  });

  it('discards late cloud results after Clear Session (invalidateSession) and transport cancel', async () => {
    const localFixture = fixtures.find((f) => f.id === 'local')!;
    const guard = new OnDeviceExecutionGuard();
    const localModel = makeMockStreamModel(JSON.stringify({ items: [] }));

    const analysis = await runLocalSemanticAnalysis({
      rawInput: localFixture.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: localModel,
      guard,
      tokenizeOptions: { prefixGenerator: () => 'C1EA40' },
    });
    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;

    // 1. Late cloud resolution after Clear Session is strictly discarded
    let resolveDelayed!: (v: unknown) => void;
    let notifyDelayedDispatched!: () => void;
    const delayedDispatched = new Promise<void>((resolve) => {
      notifyDelayedDispatched = resolve;
    });
    const delayedCloud = {
      generateContent: vi.fn(() => {
        notifyDelayedDispatched();
        return new Promise((resolve) => {
          resolveDelayed = resolve;
        }) as never;
      }),
    };

    const gateway = new CloudGateway();
    const approval1 = await createApprovalSnapshot({
      draft: analysis.draft,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      replacementMap: analysis.replacementMap,
    });

    const inFlight = gateway.sendApproved({
      draft: analysis.draft,
      approval: approval1,
      replacementMap: analysis.replacementMap,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      cloudModel: delayedCloud,
    });

    await delayedDispatched;
    // User triggers Clear Session before cloud resolves
    gateway.invalidateSession();
    resolveDelayed({
      response: { text: () => 'Late stale cloud answer', inferenceSource: InferenceSource.IN_CLOUD },
    });
    await expect(inFlight).rejects.toMatchObject({ code: 'LATE_RESULT_DISCARDED' });

    // 2. Transport abort via AbortController discards late response with TRANSPORT_ABORTED
    let resolveAborted!: (v: unknown) => void;
    let notifyAbortedDispatched!: () => void;
    const abortedDispatched = new Promise<void>((resolve) => {
      notifyAbortedDispatched = resolve;
    });
    const abortedCloud = {
      generateContent: vi.fn(() => {
        notifyAbortedDispatched();
        return new Promise((resolve) => {
          resolveAborted = resolve;
        }) as never;
      }),
    };
    const controller = new AbortController();
    const approval2 = await createApprovalSnapshot({
      draft: analysis.draft,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      replacementMap: analysis.replacementMap,
    });

    const abortedRun = gateway.sendApproved({
      draft: analysis.draft,
      approval: approval2,
      replacementMap: analysis.replacementMap,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      cloudModel: abortedCloud,
      signal: controller.signal,
    });

    await abortedDispatched;
    controller.abort();
    resolveAborted({
      response: { text: () => 'Late after abort', inferenceSource: InferenceSource.IN_CLOUD },
    });
    await expect(abortedRun).rejects.toMatchObject({ code: 'TRANSPORT_ABORTED' });
  });

  it('supports Pattern B local-only retry (with fence stripping) only when session lock is idle', async () => {
    const invoice = fixtures.find((f) => f.id === 'invoice')!;
    const guard = new OnDeviceExecutionGuard();

    // Simulate lingering local run from timeout -> Pattern B retry MUST be blocked until idle
    let resolveLingering!: (v: unknown) => void;
    const stuckModel = {
      generateContentStream: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveLingering = resolve;
          }) as never,
      ),
    };

    const timedOut = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: stuckModel,
      guard,
      timeoutMs: 15,
    });
    expect(timedOut.ok).toBe(false);
    expect(guard.getState()).toBe('lingering');

    const patternBModel = makeMockStreamModel('```json\n{"items":["Morgan Example"]}\n```');
    const blockedRetry = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_B_STAGE2_LOCAL_RETRY',
      model: patternBModel,
      guard,
    });
    expect(blockedRetry.ok).toBe(false);
    if (!blockedRetry.ok) {
      expect(blockedRetry.errorCode).toBe('CONCURRENT_IN_FLIGHT');
    }

    // Once lingering promise settles, Pattern B local retry succeeds cleanly
    resolveLingering({
      stream: (async function* () {})(),
      response: Promise.resolve({ text: () => '', inferenceSource: InferenceSource.ON_DEVICE }),
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(guard.getState()).toBe('idle');

    const okRetry = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_B_STAGE2_LOCAL_RETRY',
      model: patternBModel,
      guard,
    });
    expect(okRetry.ok).toBe(true);
    if (okRetry.ok) {
      expect(okRetry.semanticMethodUsed).toBe('PATTERN_B_STAGE2_LOCAL_RETRY');
      expect(okRetry.strippedFence).toBe(true);
    }
  });
});
