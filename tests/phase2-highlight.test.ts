/**
 * Phase 2 / 2.1 UI Highlight Helper Tests (Pure Unit Tests — Plain-Text Segment & Pair Safety).
 */
import { describe, expect, it } from 'vitest';
import { detectRuleCandidates, detectUserManualCandidates } from '../src/domain/detection';
import { tokenizeSpans } from '../src/domain/sanitize';
import { mergeSpansDeterministically } from '../src/domain/spans';
import {
  buildRestoredHighlightSegments,
  buildSourceHighlightSegments,
  buildSynchronizedResponseSegments,
} from '../src/ui/highlight';

describe('Phase 2 / 2.1 plain-text highlight segment builders', () => {
  it('splits source text cleanly around verified spans including Unicode and emoji', () => {
    const raw = '🚀 Contact 鈴木 太郎 at morgan@example.invalid ($8,500) 🔒';
    const rules = detectRuleCandidates(raw);
    const { candidates: manual } = detectUserManualCandidates(raw, ['鈴木 太郎']);
    const merged = mergeSpansDeterministically([...rules, ...manual], raw);

    const segments = buildSourceHighlightSegments(raw, merged);
    expect(segments.map((s) => s.text).join('')).toBe(raw);
    const highlighted = segments.filter((s) => Boolean(s.span)).map((s) => s.text);
    expect(highlighted).toEqual(['鈴木 太郎', 'morgan@example.invalid', '$8,500']);
  });

  it('builds single-pass restored segments and marks unknown or altered tokens separately', () => {
    const raw = 'Invoice for Morgan Example ($8,500).';
    const rules = detectRuleCandidates(raw);
    const { candidates: manual } = detectUserManualCandidates(raw, ['Morgan Example']);
    const merged = mergeSpansDeterministically([...rules, ...manual], raw);
    const { replacementMap } = tokenizeSpans(raw, merged, { prefixGenerator: () => 'AB12CD' });

    const personTok = replacementMap.originalToToken.get('Morgan Example')!;
    const cloudText = `Hello ${personTok}, your balance is [AMOUNT_99] and [[SB_AB12CD_FAKE_1]].`;

    const segments = buildRestoredHighlightSegments(cloudText, replacementMap);
    expect(segments.some((s) => s.kind === 'restored' && s.text === 'Morgan Example')).toBe(true);
    expect(segments.some((s) => s.kind === 'unknown' && s.text === '[AMOUNT_99]')).toBe(true);
    expect(segments.some((s) => s.kind === 'unknown' && s.text === '[[SB_AB12CD_FAKE_1]]')).toBe(
      true,
    );
    expect(segments.map((s) => s.text).join('')).toBe(
      'Hello Morgan Example, your balance is [AMOUNT_99] and [[SB_AB12CD_FAKE_1]].',
    );
  });

  it('pairs repeated occurrences deterministically by match index without false matches on plain text', () => {
    const raw = 'Casey Example met Casey Example about $8,500.';
    const rules = detectRuleCandidates(raw);
    const { candidates: manual } = detectUserManualCandidates(raw, ['Casey Example']);
    const merged = mergeSpansDeterministically([...rules, ...manual], raw);
    const { replacementMap } = tokenizeSpans(raw, merged, { prefixGenerator: () => '99AABB' });

    const caseyTok = replacementMap.originalToToken.get('Casey Example')!;
    const amountTok = replacementMap.originalToToken.get('$8,500')!;
    // Even if cloud also mentions literal "Casey" elsewhere, only exact token matches get paired!
    const cloudText = `Dear ${caseyTok}, note that ${caseyTok} approved ${amountTok} (literal Casey).`;

    const { cloudSegments, restoredSegments } = buildSynchronizedResponseSegments(
      cloudText,
      replacementMap,
    );

    const cloudKnown = cloudSegments.filter((s) => s.kind === 'known-token');
    const restoredKnown = restoredSegments.filter((s) => s.kind === 'restored');

    expect(cloudKnown).toHaveLength(3);
    expect(restoredKnown).toHaveLength(3);
    expect(cloudKnown.map((s) => s.pairId)).toEqual(['pair-0', 'pair-1', 'pair-2']);
    expect(restoredKnown.map((s) => s.pairId)).toEqual(['pair-0', 'pair-1', 'pair-2']);
    expect(restoredKnown.map((s) => s.text)).toEqual(['Casey Example', 'Casey Example', '$8,500']);
    // Plain trailing text "(literal Casey)." must NOT be marked restored
    expect(restoredSegments[restoredSegments.length - 1]).toMatchObject({
      kind: 'plain',
      text: ' (literal Casey).',
    });
  });
});
