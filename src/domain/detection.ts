import type { SensitiveKind, SpanCandidate } from './types';

const EMAIL_REGEX = /[A-Za-z0-9_%+-](?:[A-Za-z0-9._%+-]*[A-Za-z0-9_%+-])?@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const EMAIL_EXACT = /^[A-Za-z0-9_%+-](?:[A-Za-z0-9._%+-]*[A-Za-z0-9_%+-])?@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

// International / US / JP phone-like patterns; filtered to require >= 7 digits
const PHONE_REGEX =
  /(?<![A-Za-z0-9])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{2,4}[\s.-]\d{3,4}(?![A-Za-z0-9])/g;
const PHONE_EXACT =
  /^(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{2,4}[\s.-]\d{3,4}$/;
const COMPACT_PHONE_EXACT = /^\+?\d{7,15}$/;

// Currency symbol or ISO currency code + numeric amount (supports both $8,500 and $8500; excludes trailing sentence period)
const AMOUNT_REGEX =
  /(?:[$€£¥]\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|\b(?:USD|EUR|JPY|GBP)\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?![A-Za-z0-9])/g;
const AMOUNT_EXACT =
  /^(?:[$€£¥]\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?|(?:USD|EUR|JPY|GBP)\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/;

// UUIDs and structured hyphenated reference codes (e.g. SB-CANARY-7719, INV-2026-001)
const UUID_REGEX =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const UUID_EXACT =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REF_CODE_REGEX = /\b[A-Z]{2,}(?:-[A-Z0-9]{2,})+\b/g;
const REF_CODE_EXACT = /^[A-Z]{2,}(?:-[A-Z0-9]{2,})+$/;

function countDigits(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      count += 1;
    }
  }
  return count;
}

/**
 * Checks whether a value (after NFKC normalization) represents a formatted or compact phone number.
 * Used by S3 leakage inspection so manually protected or punctuation-adjacent phone numbers
 * still trigger digit-sequence leak checks.
 */
export function isPhoneLikeValue(value: string): boolean {
  const nfkc = value.normalize('NFKC').trim();
  if (!nfkc) return false;
  if (PHONE_EXACT.test(nfkc) && countDigits(nfkc) >= 7) return true;
  if (COMPACT_PHONE_EXACT.test(nfkc) && countDigits(nfkc) >= 10) return true;
  return false;
}

/**
 * Deterministic TypeScript classifier (D008).
 * Classifies unambiguous structured types; protects everything else as `sensitive`.
 */
export function classifySensitiveValue(value: string): SensitiveKind {
  const trimmed = value.trim();
  if (!trimmed) return 'sensitive';
  if (EMAIL_EXACT.test(trimmed)) return 'email';
  if (PHONE_EXACT.test(trimmed) && countDigits(trimmed) >= 7) return 'phone';
  if (AMOUNT_EXACT.test(trimmed)) return 'amount';
  if (UUID_EXACT.test(trimmed)) return 'identifier';
  if (REF_CODE_EXACT.test(trimmed) && countDigits(trimmed) >= 1) return 'identifier';
  return 'sensitive';
}

function collectRegexMatches(
  rawInput: string,
  regex: RegExp,
  kind: SensitiveKind,
  predicate?: (matchText: string) => boolean,
): SpanCandidate[] {
  const results: SpanCandidate[] = [];
  const cloned = new RegExp(regex.source, regex.flags);
  let match: RegExpExecArray | null;
  while ((match = cloned.exec(rawInput)) !== null) {
    const text = match[0];
    if (!text) break;
    if (!predicate || predicate(text)) {
      results.push({
        start: match.index,
        end: match.index + text.length,
        text,
        kind,
        source: 'rule',
      });
    }
  }
  return results;
}

/**
 * Deterministic rule-based sensitive information scanner (S2).
 */
export function detectRuleCandidates(rawInput: string): SpanCandidate[] {
  if (!rawInput) return [];

  return [
    ...collectRegexMatches(rawInput, EMAIL_REGEX, 'email'),
    ...collectRegexMatches(rawInput, PHONE_REGEX, 'phone', (m) => countDigits(m) >= 7),
    ...collectRegexMatches(rawInput, AMOUNT_REGEX, 'amount'),
    ...collectRegexMatches(rawInput, UUID_REGEX, 'identifier'),
    ...collectRegexMatches(rawInput, REF_CODE_REGEX, 'identifier', (m) => countDigits(m) >= 1),
  ];
}

/**
 * High-confidence deterministic PII re-scanner for edited outbound cloud drafts (TASK 04).
 * Scans NFKC-normalized text (with valid placeholders already stripped) for newly typed
 * emails, formatted phone numbers, and UUIDs without causing false positives on ordinary prose.
 */
export function detectHighConfidenceOutboundPii(inspectionText: string): SpanCandidate[] {
  if (!inspectionText) return [];
  const nfkc = inspectionText.normalize('NFKC');
  return [
    ...collectRegexMatches(nfkc, EMAIL_REGEX, 'email'),
    ...collectRegexMatches(nfkc, PHONE_REGEX, 'phone', (m) => countDigits(m) >= 7),
    ...collectRegexMatches(nfkc, UUID_REGEX, 'identifier'),
  ];
}

/**
 * Finds all exact UTF-16 occurrences of user-selected manual protection terms.
 */
export function detectUserManualCandidates(
  rawInput: string,
  manualTerms: readonly string[],
): { candidates: SpanCandidate[]; missingTerms: string[] } {
  const candidates: SpanCandidate[] = [];
  const missingTerms: string[] = [];
  const seenTerms = new Set<string>();

  for (const rawTerm of manualTerms) {
    const term = rawTerm.trim();
    if (!term || seenTerms.has(term)) continue;
    seenTerms.add(term);

    let cursor = 0;
    let foundAny = false;
    while (cursor <= rawInput.length - term.length) {
      const idx = rawInput.indexOf(term, cursor);
      if (idx === -1) break;
      foundAny = true;
      candidates.push({
        start: idx,
        end: idx + term.length,
        text: term,
        kind: classifySensitiveValue(term),
        source: 'user',
      });
      cursor = idx + term.length;
    }

    if (!foundAny) {
      missingTerms.push(term);
    }
  }

  return { candidates, missingTerms };
}
