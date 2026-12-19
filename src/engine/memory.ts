import type {
  ActorIdentity,
  AmfDatabase,
  ConflictSummary,
  DiscoveryPreview,
  MemoryLayer,
  MemoryRecord,
  RankedMemory,
  TrustLevel,
} from './types';
import { canViewMemoryRecord } from './security';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'for', 'to', 'of', 'in', 'on', 'with', 'is', 'are',
  'was', 'were', 'be', 'by', 'as', 'at', 'from', 'that', 'this', 'it', 'we', 'how',
  'what', 'when', 'where', 'why', 'do', 'does', 'did', 'should', 'can', 'will', 'our',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function computeQueryRelevance(query: string, memory: MemoryRecord): number {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) {
    return 0.5;
  }
  const titleTokens = new Set(tokenize(memory.title));
  const tagTokens = new Set(memory.tags.flatMap((t) => tokenize(t)));
  const contentTokens = new Set(tokenize(memory.content));

  let weightedHits = 0;
  for (const token of qTokens) {
    if (titleTokens.has(token)) {
      weightedHits += 1.0;
    } else if (tagTokens.has(token)) {
      weightedHits += 0.85;
    } else if (contentTokens.has(token)) {
      weightedHits += 0.6;
    } else if (
      [...titleTokens, ...contentTokens, ...tagTokens].some(
        (candidate) => candidate.includes(token) || token.includes(candidate),
      )
    ) {
      weightedHits += 0.3;
    }
  }

  return Math.min(1, Number((weightedHits / qTokens.length).toFixed(4)));
}

export function computeRecencyScore(updatedAt: string, nowMs: number = Date.now()): number {
  const updatedMs = new Date(updatedAt).getTime();
  if (Number.isNaN(updatedMs)) return 0.5;
  const ageDays = Math.max(0, (nowMs - updatedMs) / (1000 * 60 * 60 * 24));
  // Smooth half-life decay over 30 days
  return Number(Math.exp(-ageDays / 30).toFixed(4));
}

/**
 * Initial AMF ranking model from the blueprint:
 *   S = 0.50R + 0.20I + 0.15C + 0.15T
 */
export function computeRankScore(
  relevance: number,
  importance: number,
  confidence: number,
  recency: number,
): number {
  const score = 0.5 * relevance + 0.2 * importance + 0.15 * confidence + 0.15 * recency;
  return Number(Math.min(1, Math.max(0, score)).toFixed(4));
}

export function rankAndBudgetMemories(
  candidates: MemoryRecord[],
  query: string,
  tokenBudget: number,
  options?: {
    layerFilter?: MemoryLayer | 'all';
    includeSuperseded?: boolean;
    nowMs?: number;
  },
): {
  selected: RankedMemory[];
  excluded: RankedMemory[];
  usedTokens: number;
  totalCandidateTokens: number;
} {
  const nowMs = options?.nowMs ?? Date.now();
  const layerFilter = options?.layerFilter ?? 'all';
  const includeSuperseded = options?.includeSuperseded ?? false;

  const filtered = candidates.filter((m) => {
    if (!includeSuperseded && (m.status === 'superseded' || m.status === 'archived')) {
      return false;
    }
    if (layerFilter !== 'all' && m.memoryLayer !== layerFilter) {
      return false;
    }
    if (m.expiresAt && new Date(m.expiresAt).getTime() <= nowMs) {
      return false;
    }
    return true;
  });

  const scored: RankedMemory[] = filtered
    .map((memory) => {
      const relevance = computeQueryRelevance(query, memory);
      const recency = computeRecencyScore(memory.updatedAt, nowMs);
      const score = computeRankScore(relevance, memory.importance, memory.confidence, recency);
      const estimatedTokens = estimateTokens(`${memory.title}\n${memory.content}\n${memory.tags.join(' ')}`);

      const reasonParts: string[] = [];
      if (query.trim().length > 0 && relevance >= 0.4) {
        reasonParts.push(`Matches "${query.trim()}"`);
      } else if (query.trim().length > 0 && relevance > 0) {
        reasonParts.push('Partial keyword overlap');
      } else {
        reasonParts.push('Active namespace record');
      }
      if (memory.kind === 'failure') {
        reasonParts.push('Failure memory prevents repeated work');
      } else if (memory.kind === 'decision' && memory.trustLevel === 'verified') {
        reasonParts.push('Verified architectural decision');
      }
      reasonParts.push(`Trust: ${memory.trustLevel}`);

      return {
        memory,
        score,
        breakdown: {
          relevance,
          importance: memory.importance,
          confidence: memory.confidence,
          recency,
        },
        estimatedTokens,
        included: false,
        reason: reasonParts.join(' · '),
      };
    })
    .sort((a, b) => b.score - a.score);

  const selected: RankedMemory[] = [];
  const excluded: RankedMemory[] = [];
  let usedTokens = 0;
  let totalCandidateTokens = 0;
  const hasQuery = query.trim().length > 0;

  for (const item of scored) {
    totalCandidateTokens += item.estimatedTokens;
    // Drop totally irrelevant items when a specific query is supplied (unless critical decision/failure with high importance)
    const irrelevantForQuery = hasQuery && item.breakdown.relevance < 0.15 && item.memory.importance < 0.92;
    if (!irrelevantForQuery && usedTokens + item.estimatedTokens <= tokenBudget) {
      usedTokens += item.estimatedTokens;
      selected.push({ ...item, included: true });
    } else {
      const exclusionReason = irrelevantForQuery
        ? 'Excluded: low query relevance'
        : `Excluded: exceeds ${tokenBudget}-token budget`;
      excluded.push({
        ...item,
        included: false,
        reason: `${exclusionReason} (${item.reason})`,
      });
    }
  }

  return { selected, excluded, usedTokens, totalCandidateTokens };
}

const POLARITY_GROUPS: Array<{ topic: string; sideA: RegExp; sideB: RegExp }> = [
  {
    topic: 'database/auth backend',
    sideA: /\b(?:firebase|firestore)\b/i,
    sideB: /\b(?:supabase|postgres|postgresql)\b/i,
  },
  {
    topic: 'auth provider strategy',
    sideA: /\b(?:preserve|keep|retain)\s+(?:existing\s+)?authprovider\b/i,
    sideB: /\b(?:replace|remove|rewrite)\s+(?:existing\s+)?authprovider\b/i,
  },
  {
    topic: 'transport protocol',
    sideA: /\b(?:legacy\s+)?http\+sse\b/i,
    sideB: /\bstreamable\s+http\b/i,
  },
  {
    topic: 'frontend state/components',
    sideA: /\bclass\s+components?\b/i,
    sideB: /\bfunctional\s+components?\b/i,
  },
];

export function detectContradictions(
  candidate: {
    title: string;
    content: string;
    trustLevel: TrustLevel;
    namespaceId: string;
    tags: string[];
  },
  existingMemories: MemoryRecord[],
): ConflictSummary[] {
  const conflicts: ConflictSummary[] = [];
  const candidateText = `${candidate.title} ${candidate.content}`;
  const candidateTokens = new Set(tokenize(candidateText));

  for (const existing of existingMemories) {
    if (existing.namespaceId !== candidate.namespaceId || existing.status !== 'active') {
      continue;
    }
    const existingText = `${existing.title} ${existing.content}`;
    const existingTokens = new Set(tokenize(existingText));
    const overlapCount = [...candidateTokens].filter((t) => existingTokens.has(t)).length;

    let contradictionReason: string | null = null;
    for (const group of POLARITY_GROUPS) {
      const cA = group.sideA.test(candidateText);
      const cB = group.sideB.test(candidateText);
      const eA = group.sideA.test(existingText);
      const eB = group.sideB.test(existingText);
      if ((cA && eB && !cB && !eA) || (cB && eA && !cA && !eB)) {
        contradictionReason = `Conflicting stance on ${group.topic}`;
        break;
      }
    }

    if (!contradictionReason) {
      const sharedTags = candidate.tags.filter((tag) => existing.tags.includes(tag));
      if (
        sharedTags.length >= 2 &&
        overlapCount >= 2 &&
        /\b(?:must not|do not|never|deprecated|migrated away)\b/i.test(candidateText) !==
          /\b(?:must not|do not|never|deprecated|migrated away)\b/i.test(existingText)
      ) {
        contradictionReason = `Opposite directive on shared tags (${sharedTags.join(', ')})`;
      }
    }

    if (contradictionReason) {
      const existingIsProtected = existing.trustLevel === 'verified' && candidate.trustLevel !== 'verified';
      conflicts.push({
        conflictingMemoryId: existing.id,
        conflictingTitle: existing.title,
        reason: contradictionReason,
        severity: existingIsProtected ? 'high' : 'medium',
        resolutionHint: existingIsProtected
          ? 'Existing record is human-verified; inferred/observed claim cannot automatically supersede it.'
          : 'Compare evidence and timestamps; supersede the older record explicitly to preserve version history.',
      });
    }
  }

  return conflicts;
}

export function findDuplicateMemory(
  candidate: { title: string; content: string; namespaceId: string },
  existingMemories: MemoryRecord[],
): MemoryRecord | null {
  const cTokens = new Set(tokenize(`${candidate.title} ${candidate.content}`));
  if (cTokens.size === 0) return null;

  for (const existing of existingMemories) {
    if (existing.namespaceId !== candidate.namespaceId || existing.status !== 'active') {
      continue;
    }
    const eTokens = new Set(tokenize(`${existing.title} ${existing.content}`));
    if (eTokens.size === 0) continue;
    const intersection = [...cTokens].filter((t) => eTokens.has(t)).length;
    const union = new Set([...cTokens, ...eTokens]).size;
    const jaccard = intersection / union;
    if (jaccard >= 0.72) {
      return existing;
    }
  }
  return null;
}

/**
 * Cross-employee knowledge discovery:
 * Returns metadata previews ONLY for shared (non-private) records in other
 * org namespaces the actor cannot currently read, never exposing private contents.
 */
export function discoverCrossTeamKnowledge(
  db: AmfDatabase,
  actor: ActorIdentity,
  query: string,
  accessibleNamespaceIds: Set<string>,
): DiscoveryPreview[] {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return [];

  const actorOrgIds = new Set(
    db.memberships
      .filter((m) => m.userId === actor.userId && m.status === 'active')
      .map((m) => m.organizationId),
  );

  const previews: DiscoveryPreview[] = [];
  for (const memory of db.memories) {
    if (memory.status !== 'active' || memory.visibility === 'private') continue;
    if (accessibleNamespaceIds.has(memory.namespaceId)) continue;

    const ns = db.namespaces.find((n) => n.id === memory.namespaceId);
    if (!ns || !ns.organizationId || !actorOrgIds.has(ns.organizationId)) continue;
    if (!canViewMemoryRecord(memory, actor)) continue;

    const relevance = computeQueryRelevance(query, memory);
    if (relevance < 0.3) continue;

    const team = db.teams.find((t) => t.id === ns.teamId);
    previews.push({
      memoryId: memory.id,
      title: memory.title,
      sourceNamespaceName: ns.name,
      sourceTeamName: team?.name ?? 'Organization',
      memoryLayer: memory.memoryLayer,
      trustLevel: memory.trustLevel,
      updatedAt: memory.updatedAt,
      access: 'preview_only',
      actionRequired: `Request access to "${ns.name}" to view full content and linked files.`,
    });
  }

  return previews.slice(0, 6);
}
