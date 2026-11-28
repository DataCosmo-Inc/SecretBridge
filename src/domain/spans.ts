import { classifySensitiveValue } from './detection';
import type {
  CandidateSource,
  MergedSpan,
  SensitiveKind,
  SpanCandidate,
  UnresolvedProposal,
} from './types';

const KIND_PRIORITY: Record<SensitiveKind, number> = {
  email: 5,
  phone: 4,
  identifier: 3,
  amount: 2,
  sensitive: 1,
};

const SOURCE_ORDER: readonly CandidateSource[] = ['user', 'rule', 'ai'];

export class MalformedSpanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MalformedSpanError';
  }
}

function isAsciiWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[A-Za-z0-9]/.test(ch);
}

function expandToSurroundingWord(rawInput: string, start: number, end: number): string {
  let s = start;
  let e = end;
  while (s > 0 && isAsciiWordChar(rawInput[s - 1])) {
    s -= 1;
  }
  while (e < rawInput.length && isAsciiWordChar(rawInput[e])) {
    e += 1;
  }
  return rawInput.slice(s, e);
}

function isContainedInAny(
  start: number,
  end: number,
  spans: readonly { start: number; end: number }[],
): boolean {
  return spans.some((span) => span.start <= start && end <= span.end && (span.start < start || span.end > end));
}

function findCaseInsensitiveMatch(
  rawInput: string,
  proposal: string,
  excludeSpans: readonly { start: number; end: number }[] = [],
): string | undefined {
  const normProposal = proposal.normalize('NFKC').toLowerCase();
  if (!normProposal) return undefined;

  // Build NFKC-lowercased parallel search on rawInput where 1:1 length holds,
  // or fall back to case-insensitive UTF-16 scan so exact rawInput slices are always returned.
  const lowerRaw = rawInput.toLowerCase();
  const lowerProposal = proposal.toLowerCase();
  let cursor = 0;
  while (cursor <= lowerRaw.length - lowerProposal.length) {
    const idx = lowerRaw.indexOf(lowerProposal, cursor);
    if (idx === -1) break;
    const end = idx + lowerProposal.length;
    if (!isContainedInAny(idx, end, excludeSpans)) {
      return expandToSurroundingWord(rawInput, idx, end);
    }
    cursor = idx + 1;
  }

  // Fallback NFKC match across whitespace-delimited tokens if Unicode width changed
  const words = rawInput.match(/\S+/g) ?? [];
  for (const word of words) {
    if (word.normalize('NFKC').toLowerCase().includes(normProposal)) {
      return word;
    }
  }
  return undefined;
}

export interface VerifyAiProposalsResult {
  verifiedCandidates: SpanCandidate[];
  unresolvedProposals: UnresolvedProposal[];
}

const MATCHING_WRAPPERS: ReadonlyArray<readonly [string, string]> = [
  ['(', ')'],
  ['（', '）'],
  ['[', ']'],
  ['{', '}'],
  ['「', '」'],
  ['『', '』'],
  ['<', '>'],
  ['"', '"'],
  ["'", "'"],
  ['“', '”'],
];

const MEANINGFUL_TRAILING_ABBR =
  /(?:^|[\s,(])(?:Ltd|Inc|Corp|Co|LLC|L\.L\.C|LLP|PLC|Pvt|Jr|Sr|Dr|Mr|Mrs|Ms|Prof|St|Ave|Rd|Blvd|[A-Z])\.$/i;

function isWrappedByPair(value: string, open: string, close: string): boolean {
  if (value.length < 3 || !value.startsWith(open) || !value.endsWith(close)) {
    return false;
  }
  if (open === close) {
    return value.indexOf(open, 1) === value.length - 1;
  }
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === open) depth += 1;
    else if (ch === close) depth -= 1;
    // Closed before final character -> not a single enclosing wrapper (e.g. "(202) 555-(0147)")
    if (depth === 0 && i < value.length - 1) {
      return false;
    }
    if (depth < 0) return false;
  }
  return depth === 0;
}

/**
 * Deterministically refines AI-proposed boundaries (TASK 03) so non-essential outer brackets
 * or trailing sentence punctuation (e.g. "morgan@example.invalid.", "$8,500.", "(Morgan Example)")
 * do not expand spans past the sensitive value, while preserving meaningful periods such as
 * company abbreviations ("Northstar Fiction Ltd.") and numeric decimals ("$8,500.50").
 */
export function refineAiProposalBoundary(rawProposal: string): string {
  let current = rawProposal.trim();
  if (current.length < 2) return current;

  // 1. Iteratively unwrap enclosing matching brackets/quotes (e.g. "(Morgan Example)")
  let unwrapped = true;
  while (unwrapped && current.length >= 3) {
    unwrapped = false;
    for (const [open, close] of MATCHING_WRAPPERS) {
      if (isWrappedByPair(current, open, close)) {
        const inner = current.slice(open.length, current.length - close.length).trim();
        if (inner.length >= 2) {
          current = inner;
          unwrapped = true;
          break;
        }
      }
    }
  }

  // 2. Strip trailing non-period sentence punctuation (commas, semicolons, colons, etc.)
  let changed = true;
  while (changed && current.length >= 2) {
    changed = false;
    const strippedNonPeriod = current.replace(/[,;:!?。、]+$/, '').trim();
    if (strippedNonPeriod.length >= 2 && strippedNonPeriod !== current) {
      current = strippedNonPeriod;
      changed = true;
      continue;
    }

    // Strip unmatched trailing closing bracket (e.g. "morgan@example.invalid)")
    if (
      (current.endsWith(')') && !current.includes('(')) ||
      (current.endsWith('）') && !current.includes('（')) ||
      (current.endsWith(']') && !current.includes('['))
    ) {
      const candidate = current.slice(0, -1).trim();
      if (candidate.length >= 2) {
        current = candidate;
        changed = true;
        continue;
      }
    }

    // 3. Trailing period: always strip for structured types (email/phone/amount/identifier)
    // and non-abbreviation prose endings, while preserving abbreviations like "Ltd." / "Inc."
    if (current.endsWith('.')) {
      const withoutPeriod = current.slice(0, -1).trim();
      if (withoutPeriod.length >= 2) {
        const structuredKind = classifySensitiveValue(withoutPeriod);
        if (structuredKind !== 'sensitive' || !MEANINGFUL_TRAILING_ABBR.test(current)) {
          current = withoutPeriod;
          changed = true;
        }
      }
    }
  }

  return current;
}

/**
 * Deterministically verifies untrusted AI-proposed substrings against `rawInput`.
 * - Refines non-essential outer sentence punctuation/brackets while keeping meaningful punctuation.
 * - Resolves ALL exact UTF-16 occurrences (`rawInput.slice(start, end) === proposal`).
 * - Flags unmatched, case/NFKC-mismatched, overly broad, invalid-length, or partial-word
 *   AI proposals as `UnresolvedProposal (status: 'pending')`, which MUST block cloud
 *   submission until manually resolved or dismissed.
 */
export function verifyAiProposals(
  rawInput: string,
  aiProposedItems: readonly string[],
  ruleCandidates: readonly SpanCandidate[] = [],
): VerifyAiProposalsResult {
  const verifiedCandidates: SpanCandidate[] = [];
  const unresolvedProposals: UnresolvedProposal[] = [];
  const seenProposals = new Set<string>();
  let unresolvedSeq = 0;

  const maxBroadLen = Math.max(80, Math.floor(rawInput.length * 0.6));

  for (const rawItem of aiProposedItems) {
    const trimmedRaw = rawItem.trim();
    const refined = refineAiProposalBoundary(trimmedRaw);
    const proposal = refined.length >= 2 && rawInput.includes(refined) ? refined : trimmedRaw;
    if (seenProposals.has(proposal)) continue;
    seenProposals.add(proposal);

    if (proposal.length < 2) {
      unresolvedSeq += 1;
      unresolvedProposals.push({
        id: `unresolved-${unresolvedSeq}`,
        proposedText: rawItem,
        reason: 'invalid-length',
        status: 'pending',
      });
      continue;
    }

    if (rawInput.length > 20 && proposal.length > maxBroadLen) {
      unresolvedSeq += 1;
      unresolvedProposals.push({
        id: `unresolved-${unresolvedSeq}`,
        proposedText: proposal,
        reason: 'overly-broad',
        status: 'pending',
      });
      continue;
    }

    const occurrences: Array<{ start: number; end: number }> = [];
    let cursor = 0;
    while (cursor <= rawInput.length - proposal.length) {
      const idx = rawInput.indexOf(proposal, cursor);
      if (idx === -1) break;
      const end = idx + proposal.length;
      if (rawInput.slice(idx, end) === proposal) {
        occurrences.push({ start: idx, end });
      }
      cursor = end;
    }

    if (occurrences.length === 0) {
      const suggestedMatch = findCaseInsensitiveMatch(rawInput, proposal);
      unresolvedSeq += 1;
      unresolvedProposals.push({
        id: `unresolved-${unresolvedSeq}`,
        proposedText: proposal,
        reason: suggestedMatch ? 'case-or-nfkc-mismatch' : 'not-found',
        suggestedMatch,
        status: 'pending',
      });
      continue;
    }

    let flaggedPartial = false;
    for (const occ of occurrences) {
      const insideRule = isContainedInAny(occ.start, occ.end, ruleCandidates);

      if (insideRule) {
        // Example: AI extracted "morgan" which matched inside "morgan@example.invalid",
        // while "Morgan Example" exists elsewhere with different casing.
        const outsideCaseMatch = findCaseInsensitiveMatch(rawInput, proposal, ruleCandidates);
        if (!flaggedPartial && outsideCaseMatch && outsideCaseMatch !== proposal) {
          flaggedPartial = true;
          unresolvedSeq += 1;
          unresolvedProposals.push({
            id: `unresolved-${unresolvedSeq}`,
            proposedText: proposal,
            reason: 'partial-overlap',
            suggestedMatch: outsideCaseMatch,
            status: 'pending',
          });
        }
      } else {
        const cutsLeft =
          isAsciiWordChar(proposal[0]) && isAsciiWordChar(rawInput[occ.start - 1]);
        const cutsRight =
          isAsciiWordChar(proposal[proposal.length - 1]) && isAsciiWordChar(rawInput[occ.end]);
        if (!flaggedPartial && (cutsLeft || cutsRight)) {
          flaggedPartial = true;
          unresolvedSeq += 1;
          unresolvedProposals.push({
            id: `unresolved-${unresolvedSeq}`,
            proposedText: proposal,
            reason: 'partial-overlap',
            suggestedMatch: expandToSurroundingWord(rawInput, occ.start, occ.end),
            status: 'pending',
          });
        }
      }

      verifiedCandidates.push({
        start: occ.start,
        end: occ.end,
        text: proposal,
        kind: classifySensitiveValue(proposal),
        source: 'ai',
      });
    }
  }

  return { verifiedCandidates, unresolvedProposals };
}

/**
 * Validates integer UTF-16 bounds and exact substring equality for every candidate,
 * then deterministically merges overlapping/contained spans via interval union.
 */
export function mergeSpansDeterministically(
  candidates: readonly SpanCandidate[],
  rawInput: string,
): MergedSpan[] {
  if (candidates.length === 0) return [];

  for (const c of candidates) {
    if (
      !Number.isInteger(c.start) ||
      !Number.isInteger(c.end) ||
      c.start < 0 ||
      c.end > rawInput.length ||
      c.start >= c.end
    ) {
      throw new MalformedSpanError(
        `Invalid span offsets [${String(c.start)}, ${String(c.end)}) for input length ${rawInput.length}.`,
      );
    }
    const actualSlice = rawInput.slice(c.start, c.end);
    if (actualSlice !== c.text) {
      throw new MalformedSpanError(
        `Span text mismatch at [${c.start}, ${c.end}): candidate does not match exact source substring.`,
      );
    }
  }

  const sorted = [...candidates].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return b.end - a.end;
  });

  const merged: Array<{
    start: number;
    end: number;
    kind: SensitiveKind;
    sources: Set<CandidateSource>;
  }> = [];

  for (const c of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && c.start < prev.end) {
      prev.end = Math.max(prev.end, c.end);
      prev.sources.add(c.source);
      if (KIND_PRIORITY[c.kind] > KIND_PRIORITY[prev.kind]) {
        prev.kind = c.kind;
      }
    } else {
      merged.push({
        start: c.start,
        end: c.end,
        kind: c.kind,
        sources: new Set([c.source]),
      });
    }
  }

  return merged.map((item, idx) => {
    const exactText = rawInput.slice(item.start, item.end);
    // Re-classify merged text if union expanded beyond original sub-span
    const finalKind =
      KIND_PRIORITY[classifySensitiveValue(exactText)] >= KIND_PRIORITY[item.kind]
        ? classifySensitiveValue(exactText)
        : item.kind;
    return {
      id: `span-${idx + 1}`,
      start: item.start,
      end: item.end,
      text: exactText,
      kind: finalKind,
      sources: SOURCE_ORDER.filter((s) => item.sources.has(s)),
    };
  });
}
