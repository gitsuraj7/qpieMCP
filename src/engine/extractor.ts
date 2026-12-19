import { makeId } from './id';
import type {
  ExtractionCandidate,
  MemoryKind,
  MemoryLayer,
  MemoryRecord,
  TrustLevel,
  VisibilityScope,
} from './types';
import { detectPromptInjection, redactSecrets } from './security';
import { detectContradictions, findDuplicateMemory, tokenize } from './memory';

const NOISE_PATTERNS = [
  /^(?:hi|hello|hey|thanks|thank you|ok|okay|got it|sounds good|cool|nice|sure)[!.?\s]*$/i,
  /^(?:lol|haha|bye|good morning|good night)[!.?\s]*$/i,
];

function classifySentence(sentence: string): {
  salient: boolean;
  memoryLayer: MemoryLayer;
  kind: MemoryKind;
  trustLevel: TrustLevel;
  importance: number;
  confidence: number;
  recommendedScope: VisibilityScope;
  reason: string;
} {
  const lower = sentence.toLowerCase();

  if (NOISE_PATTERNS.some((p) => p.test(sentence.trim())) || sentence.trim().length < 18) {
    return {
      salient: false,
      memoryLayer: 'working',
      kind: 'fact',
      trustLevel: 'inferred',
      importance: 0.1,
      confidence: 0.2,
      recommendedScope: 'private',
      reason: 'Casual conversation or short remark filtered out.',
    };
  }

  // Failed attempts / bugs
  if (/\b(?:failed|broke|crash|error|bug|race condition|circular dependenc|root cause|rolled back|didn't work|did not work)\b/i.test(lower)) {
    return {
      salient: true,
      memoryLayer: 'episodic',
      kind: 'failure',
      trustLevel: 'observed',
      importance: 0.9,
      confidence: 0.88,
      recommendedScope: 'project',
      reason: 'Captures a failed approach or root cause so future agents avoid repeating it.',
    };
  }

  // Explicit architectural decisions
  if (/\b(?:decided|decision|must use|keep existing|preserve|retain|migrate(?:d)? to|use supabase|use postgres|architecture|do not replace|never overwrite)\b/i.test(lower)) {
    const isSpeculative = /\b(?:maybe|might|probably|guess|assume|perhaps|i think)\b/i.test(lower);
    return {
      salient: true,
      memoryLayer: 'semantic',
      kind: 'decision',
      trustLevel: isSpeculative ? 'inferred' : 'verified',
      importance: 0.92,
      confidence: isSpeculative ? 0.55 : 0.93,
      recommendedScope: /\b(?:company|org|organization|all teams|compliance|policy)\b/i.test(lower)
        ? 'organization'
        : 'project',
      reason: isSpeculative
        ? 'Potential decision marked as inferred until verified.'
        : 'Architectural or technical decision worth sharing with collaborators.',
    };
  }

  // Reusable procedures / conventions
  if (/\b(?:always run|before committing|workflow|procedure|convention|review before|checklist|deployment step|migration sequence)\b/i.test(lower)) {
    return {
      salient: true,
      memoryLayer: 'procedural',
      kind: 'procedure',
      trustLevel: 'observed',
      importance: 0.82,
      confidence: 0.85,
      recommendedScope: /\b(?:team|org|company|standard)\b/i.test(lower) ? 'team' : 'project',
      reason: 'Reusable project workflow or engineering convention.',
    };
  }

  // Personal preferences
  if (/\b(?:i prefer|my preference|prefer functional|concise output|personal project|style preference)\b/i.test(lower)) {
    return {
      salient: true,
      memoryLayer: 'semantic',
      kind: 'preference',
      trustLevel: 'observed',
      importance: 0.72,
      confidence: 0.86,
      recommendedScope: 'private',
      reason: 'Individual preference scoped privately by default.',
    };
  }

  // Active/unfinished tasks
  if (/\b(?:todo|next step|blocked|pending|still need|needs verification|remaining|unfinished|investigate)\b/i.test(lower)) {
    return {
      salient: true,
      memoryLayer: 'working',
      kind: 'task_state',
      trustLevel: 'observed',
      importance: 0.78,
      confidence: 0.82,
      recommendedScope: 'project',
      reason: 'Tracks open work or unresolved blockers for handoff continuity.',
    };
  }

  // Speculative guesses (still capture cautiously as inferred if substantive)
  if (/\b(?:maybe|probably|might|i assume|guess)\b/i.test(lower) && sentence.length >= 35) {
    return {
      salient: true,
      memoryLayer: 'episodic',
      kind: 'fact',
      trustLevel: 'inferred',
      importance: 0.45,
      confidence: 0.45,
      recommendedScope: 'private',
      reason: 'Unverified inference — held back from verified shared memory.',
    };
  }

  // Project facts
  if (/\b(?:uses|built with|hosted on|endpoint|schema|table|file|commit|version|api|auth)\b/i.test(lower) && sentence.length >= 28) {
    return {
      salient: true,
      memoryLayer: 'semantic',
      kind: 'fact',
      trustLevel: 'observed',
      importance: 0.7,
      confidence: 0.8,
      recommendedScope: 'project',
      reason: 'Durable project fact useful for cross-agent grounding.',
    };
  }

  return {
    salient: false,
    memoryLayer: 'working',
    kind: 'fact',
    trustLevel: 'inferred',
    importance: 0.2,
    confidence: 0.3,
    recommendedScope: 'private',
    reason: 'Low signal — skipped by selective memory extraction.',
  };
}

export function extractSalientMemories(
  transcript: string,
  namespaceId: string,
  existingMemories: MemoryRecord[],
): {
  candidates: ExtractionCandidate[];
  discardedCount: number;
  totalRedactions: number;
} {
  const segments = transcript
    .split(/\r?\n+|(?<=[.!?])\s+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)]|user:|assistant:|astra:|claude:|codex:)\s*/i, '').trim())
    .filter((line) => line.length > 0);

  const candidates: ExtractionCandidate[] = [];
  let discardedCount = 0;
  let totalRedactions = 0;

  for (const segment of segments) {
    const classification = classifySentence(segment);
    if (!classification.salient) {
      discardedCount += 1;
      continue;
    }

    const { sanitizedText, redactionsApplied } = redactSecrets(segment);
    totalRedactions += redactionsApplied;
    const injectionRiskDetected = detectPromptInjection(sanitizedText);

    const words = sanitizedText.split(/\s+/);
    const title = words.slice(0, 7).join(' ').replace(/[,:;.-]+$/, '');
    const tags = [...new Set(tokenize(sanitizedText).slice(0, 4))];

    const duplicate = findDuplicateMemory(
      { title, content: sanitizedText, namespaceId },
      existingMemories,
    );
    const conflicts = detectContradictions(
      {
        title,
        content: sanitizedText,
        trustLevel: classification.trustLevel,
        namespaceId,
        tags,
      },
      existingMemories,
    );

    candidates.push({
      id: makeId('cand'),
      title: title.length > 6 ? title : 'Extracted project note',
      content: sanitizedText,
      memoryLayer: classification.memoryLayer,
      kind: classification.kind,
      trustLevel: classification.trustLevel,
      recommendedScope: injectionRiskDetected ? 'private' : classification.recommendedScope,
      confidence: classification.confidence,
      importance: classification.importance,
      tags,
      redactionsApplied,
      injectionRiskDetected,
      reason: injectionRiskDetected
        ? 'Flagged for prompt-injection text; restricted to private untrusted data.'
        : classification.reason,
      duplicateOfId: duplicate?.id ?? null,
      conflictWithId: conflicts[0]?.conflictingMemoryId ?? null,
    });
  }

  return { candidates, discardedCount, totalRedactions };
}
