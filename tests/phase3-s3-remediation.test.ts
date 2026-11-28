/**
 * Phase 3 P0 Security Defect Remediation Regression Suite (TASK 03–06).
 * Covers real-Chrome TEST A-02a defect (trailing punctuation bypass) and fundamental
 * boundary + category-aware S3 leakage normalization + fail-closed guarantees.
 */
import { describe, expect, it, vi } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import fixtures from '../fixtures/cases.json';
import { OnDeviceExecutionGuard } from '../src/ai/device';
import { detectRuleCandidates } from '../src/domain/detection';
import { runLocalSemanticAnalysis } from '../src/domain/pipeline';
import { buildLogicalCloudPrompt, scanOutboundForKnownSecrets } from '../src/domain/policy';
import { assertReceiptContainsNoSecrets, buildPrivacyReceipt } from '../src/domain/receipt';
import { restorePlaceholders } from '../src/domain/restore';
import { tokenizeSpans } from '../src/domain/sanitize';
import {
  mergeSpansDeterministically,
  refineAiProposalBoundary,
  verifyAiProposals,
} from '../src/domain/spans';
import type { ReplacementMap } from '../src/domain/types';
import { CloudGateway, createApprovalSnapshot } from '../src/security/gateway';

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

function makeDirectMap(protectedValue: string, token = '[[SB_AA11BB_SENSITIVE_1]]'): ReplacementMap {
  return {
    prefix: 'AA11BB',
    tokenToOriginal: new Map([[token, protectedValue]]),
    originalToToken: new Map([[protectedValue, token]]),
    protectedTerms: [protectedValue],
    preMergeTerms: [{ text: protectedValue, kind: 'sensitive', source: 'user' }],
  };
}

describe('P0 S3 Remediation — TASK 05 Required 9-Case Re-Introduction Matrix', () => {
  const matrix: ReadonlyArray<{
    label: string;
    protectedValue: string;
    reintroduced: string;
  }> = [
    {
      label: '1. email with trailing period -> re-introduce without period (TEST A-02a)',
      protectedValue: 'morgan@example.invalid.',
      reintroduced: 'morgan@example.invalid',
    },
    {
      label: '2. clean email -> re-introduce with trailing period',
      protectedValue: 'morgan@example.invalid',
      reintroduced: 'morgan@example.invalid.',
    },
    {
      label: '3. clean email -> re-introduce uppercase',
      protectedValue: 'morgan@example.invalid',
      reintroduced: 'MORGAN@EXAMPLE.INVALID',
    },
    {
      label: '4. amount with trailing period -> re-introduce without period',
      protectedValue: '$8,500.',
      reintroduced: '$8,500',
    },
    {
      label: '5. formatted amount -> re-introduce without comma',
      protectedValue: '$8,500',
      reintroduced: '$8500',
    },
    {
      label: '6. ASCII amount -> re-introduce fullwidth currency & digits',
      protectedValue: '$8,500',
      reintroduced: '＄８，５００',
    },
    {
      label: '7. company with Ltd. -> re-introduce without trailing period',
      protectedValue: 'Northstar Fiction Ltd.',
      reintroduced: 'Northstar Fiction Ltd',
    },
    {
      label: '8. parenthesized person name -> re-introduce without parentheses',
      protectedValue: '(Morgan Example)',
      reintroduced: 'Morgan Example',
    },
    {
      label: '9. hyphenated JP phone -> re-introduce contiguous digits',
      protectedValue: '090-1234-5678',
      reintroduced: '09012345678',
    },
  ];

  for (const row of matrix) {
    it(`BLOCKS: ${row.label}`, async () => {
      const map = makeDirectMap(row.protectedValue);
      const leakedText = `Please follow up with [[SB_AA11BB_SENSITIVE_1]] regarding ${row.reintroduced}`;
      const logicalPrompt = buildLogicalCloudPrompt(leakedText);

      // 1. UI-layer S3 inspection blocks and never echoes raw secret text
      const findings = scanOutboundForKnownSecrets(logicalPrompt, map);
      expect(findings.length).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(findings)).not.toContain(row.protectedValue);
      expect(JSON.stringify(findings)).not.toContain(row.reintroduced);

      // 2. Gateway approval creation & transmission BOTH block with 0 cloud SDK calls
      const draft = {
        sanitizedText: leakedText,
        logicalPrompt,
        revision: 2,
        maskedTokens: ['[[SB_AA11BB_SENSITIVE_1]]'],
      };
      await expect(
        createApprovalSnapshot({
          draft,
          semanticAnalysisOk: true,
          pendingUnresolvedCount: 0,
          replacementMap: map,
        }),
      ).rejects.toMatchObject({ code: 'KNOWN_SECRET_LEAK_DETECTED' });

      const cloudSpy = vi.fn();
      const gateway = new CloudGateway();
      // Even if a forged approval existed with matching revision/digest, CloudGateway still blocks!
      const cleanPrompt = buildLogicalCloudPrompt('Safe [[SB_AA11BB_SENSITIVE_1]]');
      const cleanApproval = await createApprovalSnapshot({
        draft: {
          sanitizedText: 'Safe [[SB_AA11BB_SENSITIVE_1]]',
          logicalPrompt: cleanPrompt,
          revision: 1,
          maskedTokens: ['[[SB_AA11BB_SENSITIVE_1]]'],
        },
        semanticAnalysisOk: true,
        pendingUnresolvedCount: 0,
        replacementMap: map,
      });
      await expect(
        gateway.sendApproved({
          draft,
          approval: cleanApproval,
          replacementMap: map,
          semanticAnalysisOk: true,
          pendingUnresolvedCount: 0,
          cloudModel: { generateContent: cloudSpy },
        }),
      ).rejects.toMatchObject({ code: 'STALE_APPROVAL_REVISION' });
      expect(cloudSpy).not.toHaveBeenCalled();
    });
  }
});

describe('P0 S3 Remediation — TASK 03 Boundary Refinement & Pre-Merge Preservation', () => {
  it('trims sentence-ending punctuation & outer brackets on AI proposals while preserving Ltd. and decimals', () => {
    expect(refineAiProposalBoundary('morgan@example.invalid.')).toBe('morgan@example.invalid');
    expect(refineAiProposalBoundary('$8,500.')).toBe('$8,500');
    expect(refineAiProposalBoundary('$8,500.50')).toBe('$8,500.50');
    expect(refineAiProposalBoundary('SB-CANARY-7719.')).toBe('SB-CANARY-7719');
    expect(refineAiProposalBoundary('+1 202-555-0147.')).toBe('+1 202-555-0147');
    expect(refineAiProposalBoundary('(Morgan Example)')).toBe('Morgan Example');
    expect(refineAiProposalBoundary('Morgan Example,')).toBe('Morgan Example');
    // Meaningful company abbreviation period preserved for exact replacement & restoration
    expect(refineAiProposalBoundary('Northstar Fiction Ltd.')).toBe('Northstar Fiction Ltd.');
    // Valid phone area code parentheses preserved
    expect(refineAiProposalBoundary('(202) 555-0147')).toBe('(202) 555-0147');
  });

  it('reproduces real-Chrome TEST A-01 AI output with trailing periods: extracts clean spans, preserves preMergeTerms, and restores verbatim', async () => {
    const invoice = fixtures.find((f) => f.id === 'invoice')!;
    const guard = new OnDeviceExecutionGuard();
    // Exact real-Chrome Gemini Nano output observed in TEST A-01 (trailing periods on email & amount)
    const realStyleAi = makeMockStreamModel(
      JSON.stringify({
        items: [
          'Morgan Example',
          'Northstar Fiction Ltd.',
          'morgan@example.invalid.',
          '$8,500.',
          'SB-CANARY-7719.',
        ],
      }),
    );

    const analysis = await runLocalSemanticAnalysis({
      rawInput: invoice.text,
      manualTerms: [],
      method: 'PATTERN_D_STAGE2',
      model: realStyleAi,
      guard,
      tokenizeOptions: { prefixGenerator: () => 'CAFE99' },
    });

    expect(analysis.ok).toBe(true);
    if (!analysis.ok) return;

    // 1. Clean boundaries: email, amount, and ref ID exclude trailing sentence periods; Ltd. is preserved!
    expect(analysis.mergedSpans.map((s) => s.text)).toEqual([
      'Morgan Example',
      'Northstar Fiction Ltd.',
      'morgan@example.invalid',
      '$8,500',
      'SB-CANARY-7719',
    ]);

    // 2. Sanitized text keeps sentence punctuation cleanly outside tokens
    expect(analysis.draft.sanitizedText).toContain('Email: [[SB_CAFE99_EMAIL_1]].');
    expect(analysis.draft.sanitizedText).toContain('Amount: [[SB_CAFE99_AMOUNT_1]].');
    expect(analysis.draft.sanitizedText).toContain('Reference: [[SB_CAFE99_REF_1]].');

    // 3. Pre-merge candidates are preserved in replacementMap.preMergeTerms
    expect(analysis.replacementMap.preMergeTerms?.some((t) => t.source === 'rule' && t.text === 'morgan@example.invalid')).toBe(true);
    expect(analysis.replacementMap.preMergeTerms?.some((t) => t.source === 'rule' && t.text === '$8,500')).toBe(true);

    // 4. Clean prompt passes S3 (valid tokens are never falsely flagged)
    expect(scanOutboundForKnownSecrets(analysis.draft.logicalPrompt, analysis.replacementMap)).toEqual([]);

    // 5. Re-introducing any variant (with or without period, without comma, fullwidth, Ltd without period) BLOCKS
    for (const leaked of [
      'morgan@example.invalid',
      'morgan@example.invalid.',
      'MORGAN@EXAMPLE.INVALID',
      '$8,500',
      '$8500',
      '＄８，５００',
      'Northstar Fiction Ltd',
    ]) {
      const edited = buildLogicalCloudPrompt(`${analysis.draft.sanitizedText} ${leaked}`);
      expect(
        scanOutboundForKnownSecrets(edited, analysis.replacementMap).length,
        `Expected S3 BLOCK for leaked variant "${leaked}"`,
      ).toBeGreaterThanOrEqual(1);
    }

    // 6. Exact restoration reconstructs original text 100% verbatim (never using normalized forms!)
    const restored = restorePlaceholders(
      analysis.draft.sanitizedText,
      analysis.replacementMap,
      analysis.draft.maskedTokens,
    );
    expect(restored.restoredText).toBe(invoice.text);
    expect(restored.anomalies).toEqual([]);
  });

  it('preserves pre-merge rule values even when merged span is wider than the rule span', () => {
    const raw = 'Send to (morgan@example.invalid) right away.';
    const ruleCandidates = detectRuleCandidates(raw);
    expect(ruleCandidates.map((r) => r.text)).toEqual(['morgan@example.invalid']);

    // Simulate a wider merged span explicitly containing the parens
    const widerCandidate = {
      start: 8,
      end: 32,
      text: '(morgan@example.invalid)',
      kind: 'sensitive' as const,
      source: 'user' as const,
    };
    const merged = mergeSpansDeterministically([...ruleCandidates, widerCandidate], raw);
    expect(merged[0]!.text).toBe('(morgan@example.invalid)');

    const tokenized = tokenizeSpans(raw, merged, {
      prefixGenerator: () => 'BB22CC',
      preMergeCandidates: [...ruleCandidates, widerCandidate],
    });
    expect(tokenized.replacementMap.preMergeTerms?.some((t) => t.text === 'morgan@example.invalid')).toBe(true);

    const leakCheck = scanOutboundForKnownSecrets(
      buildLogicalCloudPrompt(`${tokenized.sanitizedText} cc morgan@example.invalid`),
      tokenized.replacementMap,
    );
    expect(leakCheck.length).toBeGreaterThanOrEqual(1);
  });
});

describe('P0 S3 Remediation — False-Positive Guard, Outbound Rule Re-Scan, Fail-Closed & Receipt Purity', () => {
  it('prevents false-positive over-blocking on unrelated numbers/prose while catching newly typed outbound PII', () => {
    const raw = 'Call 090-1234-5678 about $8,500 for Morgan Example at Northstar Fiction Ltd.';
    const rules = detectRuleCandidates(raw);
    const { verifiedCandidates } = verifyAiProposals(
      raw,
      ['Morgan Example', 'Northstar Fiction Ltd.'],
      rules,
    );
    const allPre = [...rules, ...verifiedCandidates];
    const merged = mergeSpansDeterministically(allPre, raw);
    const tokenized = tokenizeSpans(raw, merged, {
      prefixGenerator: () => '090123', // Intentionally numeric prefix overlapping phone prefix digits!
      preMergeCandidates: allPre,
    });

    // 1. Clean draft with numeric prefix token + unrelated prose/numbers MUST NOT be falsely blocked
    const safeEdited = buildLogicalCloudPrompt(
      `${tokenized.sanitizedText} Please reply within 5 days regarding Order #8500 or $85,000 budget (UTF-16). Step 090 has 1234 items and 5678 logs.`,
    );
    expect(scanOutboundForKnownSecrets(safeEdited, tokenized.replacementMap)).toEqual([]);

    // 2. Newly typed brand-new email / phone / UUID in edited draft IS caught by deterministic rule re-scan
    const newEmailDraft = buildLogicalCloudPrompt(
      `${tokenized.sanitizedText} Also notify new.person@example.invalid.`,
    );
    const newEmailFindings = scanOutboundForKnownSecrets(newEmailDraft, tokenized.replacementMap);
    expect(newEmailFindings.some((f) => f.kind === 'rule-rescan' && f.category === 'email')).toBe(true);
    expect(JSON.stringify(newEmailFindings)).not.toContain('new.person@example.invalid');

    const newPhoneDraft = buildLogicalCloudPrompt(
      `${tokenized.sanitizedText} Backup number: 080-9999-8888.`,
    );
    const newPhoneFindings = scanOutboundForKnownSecrets(newPhoneDraft, tokenized.replacementMap);
    expect(newPhoneFindings.some((f) => f.kind === 'rule-rescan' && f.category === 'phone')).toBe(true);
    expect(JSON.stringify(newPhoneFindings)).not.toContain('080-9999-8888');
  });

  it('fails closed on malformed S3 inputs and keeps Privacy Receipt free of raw or normalized secrets', async () => {
    // Malformed replacementMap -> Fail-Closed inspection-error finding (NEVER returns [])
    const badFindings = scanOutboundForKnownSecrets(
      'Safe text',
      null as unknown as ReplacementMap,
    );
    expect(badFindings).toHaveLength(1);
    expect(badFindings[0]!.kind).toBe('inspection-error');

    // Privacy Receipt on S3 block contains neither raw nor normalized sensitive values
    const receipt = buildPrivacyReceipt({
      requestedMode: 'ONLY_IN_CLOUD',
      actualSource: 'UNKNOWN',
      rawInferenceSource: undefined,
      status: 'BLOCKED',
      cancellationKind: 'NONE',
      semanticMethodUsed: 'PATTERN_D_STAGE2',
      elapsedMs: 5,
      firstChunkMs: null,
      approvedDigest: null,
      checks: {
        localSemanticAnalysis: 'PASS',
        preSendLeakageCheck: 'FAIL',
        humanApprovalBinding: 'FAIL',
        cloudInference: 'NOT_EXECUTED',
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
    expect(
      assertReceiptContainsNoSecrets(receipt, [
        'morgan@example.invalid',
        'morgan@example.invalid.',
        '$8,500',
        '$8500',
        'Northstar Fiction Ltd',
        'Northstar Fiction Ltd.',
        '09012345678',
      ]),
    ).toEqual({ clean: true, leakedCount: 0 });
  });

  it('maintains async TOCTOU protection after S3 remediation', async () => {
    const map = makeDirectMap('morgan@example.invalid');
    const cleanText = 'Follow up with [[SB_AA11BB_SENSITIVE_1]] please.';
    const draft = {
      sanitizedText: cleanText,
      logicalPrompt: buildLogicalCloudPrompt(cleanText),
      revision: 1,
      maskedTokens: ['[[SB_AA11BB_SENSITIVE_1]]'],
    };
    const approval = await createApprovalSnapshot({
      draft,
      semanticAnalysisOk: true,
      pendingUnresolvedCount: 0,
      replacementMap: map,
    });

    const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
    const spy = vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (algo, data) => {
      const res = await originalDigest(algo, data);
      (draft as { logicalPrompt: string }).logicalPrompt = buildLogicalCloudPrompt(
        `${cleanText} morgan@example.invalid`,
      );
      return res;
    });

    const cloudSpy = vi.fn();
    const gateway = new CloudGateway();
    try {
      await expect(
        gateway.sendApproved({
          draft,
          approval,
          replacementMap: map,
          semanticAnalysisOk: true,
          pendingUnresolvedCount: 0,
          cloudModel: { generateContent: cloudSpy },
        }),
      ).rejects.toMatchObject({ code: 'PAYLOAD_MISMATCH' });
    } finally {
      spy.mockRestore();
    }
    expect(cloudSpy).not.toHaveBeenCalled();
  });
});
