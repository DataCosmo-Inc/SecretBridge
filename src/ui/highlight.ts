import type { MergedSpan, ReplacementMap } from '../domain/types';

export interface SourceHighlightSegment {
  key: string;
  text: string;
  span?: MergedSpan;
}

export interface CloudHighlightSegment {
  key: string;
  text: string;
  kind: 'plain' | 'known-token' | 'unknown-token';
  token?: string;
  pairId?: string;
}

export interface RestoredHighlightSegment {
  key: string;
  text: string;
  kind: 'plain' | 'restored' | 'unknown';
  token?: string;
  pairId?: string;
}

export interface SynchronizedResponseSegments {
  cloudSegments: CloudHighlightSegment[];
  restoredSegments: RestoredHighlightSegment[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits `rawInput` into plain and highlighted segments using verified non-overlapping
 * UTF-16 MergedSpans. Rendered strictly via React text nodes (zero HTML injection).
 */
export function buildSourceHighlightSegments(
  rawInput: string,
  mergedSpans: readonly MergedSpan[],
): SourceHighlightSegment[] {
  if (!rawInput) return [];
  if (mergedSpans.length === 0) {
    return [{ key: 'plain-0', text: rawInput }];
  }

  const sorted = [...mergedSpans].sort((a, b) => a.start - b.start);
  const segments: SourceHighlightSegment[] = [];
  let cursor = 0;

  for (const span of sorted) {
    if (span.start < cursor || span.end > rawInput.length || span.start >= span.end) {
      continue;
    }
    if (span.start > cursor) {
      segments.push({
        key: `plain-${cursor}`,
        text: rawInput.slice(cursor, span.start),
      });
    }
    segments.push({
      key: `span-${span.id}`,
      text: rawInput.slice(span.start, span.end),
      span,
    });
    cursor = span.end;
  }

  if (cursor < rawInput.length) {
    segments.push({
      key: `plain-${cursor}`,
      text: rawInput.slice(cursor),
    });
  }

  return segments;
}

const UNKNOWN_TOKEN_SCAN =
  /\[\[[^\]\r\n]{1,80}\]\]|\[(?:SB_[A-Z0-9]+_[A-Z0-9_]+|(?:PERSON|ORG|ORGANIZATION|EMAIL|PHONE|AMOUNT|REF|ID|IDENTIFIER|SENSITIVE)[_\-\s]*\d+)\]/gi;

/**
 * Builds synchronized single-pass plain-text React segments for BOTH Cloud Response
 * (known tokens highlighted in Blue) and Restored Response (restored values highlighted
 * in Teal/Emerald). Each matched token occurrence receives a deterministic `pairId`
 * derived directly from the single-pass match position (never naive text search on restored text).
 */
export function buildSynchronizedResponseSegments(
  cloudText: string,
  replacementMap: ReplacementMap,
): SynchronizedResponseSegments {
  if (!cloudText) {
    return { cloudSegments: [], restoredSegments: [] };
  }

  const knownTokens = Array.from(replacementMap.tokenToOriginal.keys()).sort(
    (a, b) => b.length - a.length,
  );
  const prefixPattern = replacementMap.prefix
    ? `\\[{0,2}SB_${escapeRegex(replacementMap.prefix)}_[A-Z0-9_]+\\]{0,2}`
    : null;

  const parts: string[] = [];
  if (knownTokens.length > 0) {
    parts.push(...knownTokens.map(escapeRegex));
  }
  parts.push(UNKNOWN_TOKEN_SCAN.source);
  if (prefixPattern) {
    parts.push(prefixPattern);
  }

  const combined = new RegExp(parts.join('|'), 'gi');
  const cloudSegments: CloudHighlightSegment[] = [];
  const restoredSegments: RestoredHighlightSegment[] = [];
  let cursor = 0;
  let seq = 0;
  let pairSeq = 0;

  for (const match of cloudText.matchAll(combined)) {
    const matched = match[0];
    const start = match.index ?? 0;
    if (start < cursor) continue;

    if (start > cursor) {
      const plain = cloudText.slice(cursor, start);
      cloudSegments.push({ key: `c-plain-${seq}`, text: plain, kind: 'plain' });
      restoredSegments.push({ key: `r-plain-${seq}`, text: plain, kind: 'plain' });
      seq += 1;
    }

    const original = replacementMap.tokenToOriginal.get(matched);
    if (original !== undefined) {
      const pairId = `pair-${pairSeq++}`;
      cloudSegments.push({
        key: `c-tok-${seq}`,
        text: matched,
        kind: 'known-token',
        token: matched,
        pairId,
      });
      restoredSegments.push({
        key: `r-res-${seq}`,
        text: original,
        kind: 'restored',
        token: matched,
        pairId,
      });
      seq += 1;
    } else {
      const pairId = `unk-${pairSeq++}`;
      cloudSegments.push({
        key: `c-unk-${seq}`,
        text: matched,
        kind: 'unknown-token',
        token: matched,
        pairId,
      });
      restoredSegments.push({
        key: `r-unk-${seq}`,
        text: matched,
        kind: 'unknown',
        token: matched,
        pairId,
      });
      seq += 1;
    }

    cursor = start + matched.length;
  }

  if (cursor < cloudText.length) {
    const tail = cloudText.slice(cursor);
    cloudSegments.push({ key: `c-plain-${seq}`, text: tail, kind: 'plain' });
    restoredSegments.push({ key: `r-plain-${seq}`, text: tail, kind: 'plain' });
  }

  return { cloudSegments, restoredSegments };
}

/**
 * Convenience wrapper returning restored segments only (preserves Phase 2 helper contract).
 */
export function buildRestoredHighlightSegments(
  cloudText: string,
  replacementMap: ReplacementMap,
): RestoredHighlightSegment[] {
  return buildSynchronizedResponseSegments(cloudText, replacementMap).restoredSegments;
}
