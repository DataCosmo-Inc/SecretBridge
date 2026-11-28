import type { ReplacementMap, RestorationAnomaly, RestorationResult } from './types';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const DOUBLE_BRACKET_TOKEN_REGEX = /\[\[[^\]\r\n]{1,80}\]\]/g;
const GENERIC_PLACEHOLDER_REGEX =
  /\[(?:SB_[A-Z0-9]+_[A-Z0-9_]+|(?:PERSON|ORG|ORGANIZATION|EMAIL|PHONE|AMOUNT|REF|ID|IDENTIFIER|SENSITIVE)[_\-\s]*\d+)\]/gi;

/**
 * Secure Single-Pass Local Reconstruction (docs/02-architecture.md & docs/08-phase1-plan.md).
 * - Replaces ONLY exact known tokens from `replacementMap` once in a single pass
 *   (prevents recursive substitution if an original value contains placeholder-like text).
 * - Leaves unknown, altered, or malformed placeholders visible verbatim with explicit warnings.
 * - Flags any expected tokens omitted by the cloud response.
 */
export function restorePlaceholders(
  cloudText: string,
  replacementMap: ReplacementMap,
  expectedTokens: readonly string[] = [],
): RestorationResult {
  const knownTokens = Array.from(replacementMap.tokenToOriginal.keys());
  const seenKnownTokens = new Set<string>();
  let restoredTokenCount = 0;

  let restoredText = cloudText;

  if (knownTokens.length > 0) {
    // Longest-first alternation ensures exact single-pass replacement without re-scanning originals
    const pattern = knownTokens
      .sort((a, b) => b.length - a.length)
      .map(escapeRegex)
      .join('|');
    const knownTokenRegex = new RegExp(pattern, 'g');

    restoredText = cloudText.replace(knownTokenRegex, (matchedToken) => {
      const original = replacementMap.tokenToOriginal.get(matchedToken);
      if (original === undefined) {
        return matchedToken;
      }
      seenKnownTokens.add(matchedToken);
      restoredTokenCount += 1;
      return original;
    });
  }

  const anomalies: RestorationAnomaly[] = [];
  const reportedUnknowns = new Set<string>();

  const recordUnknown = (token: string, detail: string) => {
    if (reportedUnknowns.has(token)) return;
    reportedUnknowns.add(token);
    anomalies.push({
      type: 'unknown-placeholder',
      token,
      message: detail,
    });
  };

  const reportedRanges: Array<{ start: number; end: number }> = [];
  const overlapsReported = (start: number, end: number) =>
    reportedRanges.some((r) => start < r.end && end > r.start);

  // 1. Detect unknown double-bracket tokens in cloud output
  for (const match of cloudText.matchAll(DOUBLE_BRACKET_TOKEN_REGEX)) {
    const token = match[0];
    const start = match.index ?? 0;
    const end = start + token.length;
    if (!replacementMap.tokenToOriginal.has(token)) {
      reportedRanges.push({ start, end });
      recordUnknown(
        token,
        `Unknown or altered placeholder "${token}" remained in cloud output and was not restored.`,
      );
    }
  }

  // 2. Detect malformed/broken session-prefix tokens in cloudText (never scan restoredText)
  // Catches stripped/asymmetric brackets and case-mutated variants (e.g. [[SB_4A9C1E_EMAIL_1], sb_4a9c1e_email_1)
  if (replacementMap.prefix) {
    const brokenPrefixRegex = new RegExp(
      `\\[{0,2}SB_${escapeRegex(replacementMap.prefix)}_[A-Z0-9_]+\\]{0,2}`,
      'gi',
    );
    for (const match of cloudText.matchAll(brokenPrefixRegex)) {
      const token = match[0];
      const start = match.index ?? 0;
      const end = start + token.length;
      if (replacementMap.tokenToOriginal.has(token)) {
        continue;
      }
      if (overlapsReported(start, end)) {
        continue;
      }
      reportedRanges.push({ start, end });
      recordUnknown(
        token,
        `Malformed or altered session placeholder "${token}" remained unrestored in cloud output.`,
      );
    }
  }

  // 3. Detect single-bracket altered/generic placeholders (e.g. [SB_...], [PERSON_1])
  for (const match of cloudText.matchAll(GENERIC_PLACEHOLDER_REGEX)) {
    const token = match[0];
    const start = match.index ?? 0;
    const end = start + token.length;
    if (!replacementMap.tokenToOriginal.has(token)) {
      // Avoid double-reporting inner match of an already-known [[...]] token or already-reported broken token
      const wrapped = cloudText.slice(Math.max(0, start - 1), start + token.length + 1);
      if (replacementMap.tokenToOriginal.has(wrapped) || overlapsReported(start, end)) {
        continue;
      }
      reportedRanges.push({ start, end });
      recordUnknown(
        token,
        `Altered or unexpected placeholder "${token}" detected in cloud output and left verbatim.`,
      );
    }
  }

  // 4. Detect expected tokens omitted by cloud response
  for (const expected of expectedTokens) {
    if (!seenKnownTokens.has(expected)) {
      anomalies.push({
        type: 'missing-placeholder',
        token: expected,
        message: `Expected placeholder "${expected}" from approved prompt did not appear in cloud output.`,
      });
    }
  }

  return {
    restoredText,
    restoredTokenCount,
    anomalies,
  };
}
