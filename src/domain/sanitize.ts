import type {
  MergedSpan,
  PreMergeSensitiveTerm,
  ReplacementMap,
  SensitiveKind,
  SpanCandidate,
} from './types';

export class TokenCollisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenCollisionError';
  }
}

export function generateSessionPrefix(): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

const KIND_TOKEN_LABEL: Record<SensitiveKind, string> = {
  email: 'EMAIL',
  phone: 'PHONE',
  amount: 'AMOUNT',
  identifier: 'REF',
  sensitive: 'SENSITIVE',
};

export interface TokenizeOptions {
  prefixGenerator?: () => string;
  maxPrefixRetries?: number;
  extraProtectedTerms?: readonly string[];
  /**
   * Pre-merge verified AI, rule, and manual candidates preserved strictly in memory
   * inside `replacementMap.preMergeTerms` for S3 leakage inspection (TASK 04).
   * Never alters exact `tokenToOriginal` restoration mappings.
   */
  preMergeCandidates?: readonly SpanCandidate[];
}

export interface TokenizeResult {
  sanitizedText: string;
  replacementMap: ReplacementMap;
  maskedTokens: string[];
}

/**
 * Collision-safe Tokenization Engine:
 * - Generates a random session prefix (`SB_<HEX>`), retrying if it collides with `rawInput`.
 * - Reuses the same token for identical exact sensitive strings across repeated occurrences.
 * - Replaces spans strictly right-to-left over verified UTF-16 offsets (Unicode/emoji safe).
 */
export function tokenizeSpans(
  rawInput: string,
  mergedSpans: readonly MergedSpan[],
  options: TokenizeOptions = {},
): TokenizeResult {
  const prefixGenerator = options.prefixGenerator ?? generateSessionPrefix;
  const maxRetries = options.maxPrefixRetries ?? 8;

  let chosenPrefix: string | null = null;
  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
    const candidatePrefix = prefixGenerator();
    if (!candidatePrefix || !/^[A-Z0-9]{4,16}$/.test(candidatePrefix)) {
      throw new TokenCollisionError('Invalid session prefix generated.');
    }
    if (!rawInput.includes(`SB_${candidatePrefix}`)) {
      chosenPrefix = candidatePrefix;
      break;
    }
  }

  if (!chosenPrefix) {
    throw new TokenCollisionError(
      'Unable to generate a collision-free token prefix against source text.',
    );
  }

  const tokenToOriginal = new Map<string, string>();
  const originalToToken = new Map<string, string>();
  const kindCounters: Record<SensitiveKind, number> = {
    email: 0,
    phone: 0,
    amount: 0,
    identifier: 0,
    sensitive: 0,
  };

  // Assign tokens left-to-right for human-readable sequential numbering
  const spanAssignments: Array<{ span: MergedSpan; token: string }> = [];
  for (const span of mergedSpans) {
    let token = originalToToken.get(span.text);
    if (!token) {
      kindCounters[span.kind] += 1;
      const label = KIND_TOKEN_LABEL[span.kind];
      token = `[[SB_${chosenPrefix}_${label}_${kindCounters[span.kind]}]]`;
      if (rawInput.includes(token)) {
        throw new TokenCollisionError(`Generated token collided with source text: ${token}`);
      }
      originalToToken.set(span.text, token);
      tokenToOriginal.set(token, span.text);
    }
    spanAssignments.push({ span, token });
  }

  // Apply replacements strictly right-to-left so earlier UTF-16 offsets never shift
  const descending = [...spanAssignments].sort((a, b) => b.span.start - a.span.start);
  let sanitizedText = rawInput;
  for (const { span, token } of descending) {
    sanitizedText = sanitizedText.slice(0, span.start) + token + sanitizedText.slice(span.end);
  }

  const protectedTerms = Array.from(
    new Set([
      ...tokenToOriginal.values(),
      ...(options.extraProtectedTerms ?? []).map((t) => t.trim()).filter(Boolean),
    ]),
  );

  const preMergeTerms: PreMergeSensitiveTerm[] = [];
  const seenPreMerge = new Set<string>();
  for (const candidate of options.preMergeCandidates ?? []) {
    const text = candidate.text;
    if (!text) continue;
    const key = `${candidate.source}:${candidate.kind}:${text}`;
    if (seenPreMerge.has(key)) continue;
    seenPreMerge.add(key);
    preMergeTerms.push({
      text,
      kind: candidate.source === 'user' ? 'manual' : candidate.kind,
      source: candidate.source,
    });
  }

  return {
    sanitizedText,
    replacementMap: {
      prefix: chosenPrefix,
      tokenToOriginal,
      originalToToken,
      protectedTerms,
      preMergeTerms,
    },
    maskedTokens: Array.from(tokenToOriginal.keys()),
  };
}
