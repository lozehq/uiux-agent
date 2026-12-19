import {
  type CapabilityCard,
  type CapabilitySearchRequest,
  CapabilitySearchRequestSchema,
  type CapabilitySearchResponse,
  type PublicComponentContract,
  projectPublicContract,
} from "@uiux-agent/schema";
import {
  type EmbeddingProvider,
  NoopEmbeddingProvider,
  cosineSimilarity,
} from "./embeddings.js";
import type { RegistryStore } from "./store.js";

const RRF_K = 60;

export function estimateJsonTokens(value: unknown): number {
  const raw = JSON.stringify(value);
  return Math.ceil(raw.length / 3.5);
}

function extractQueryTerms(query: string): string[] {
  const lower = query.toLowerCase();
  const latin = lower.match(/[a-z0-9][a-z0-9_-]{1,}/g) ?? [];
  const cjkRuns = query.match(/[一-鿿㐀-䶿]+/g) ?? [];
  const cjkBigrams: string[] = [];
  for (const run of cjkRuns) {
    if (run.length === 1) {
      cjkBigrams.push(run);
    } else {
      for (let i = 0; i < run.length - 1; i++) {
        cjkBigrams.push(run.slice(i, i + 2));
      }
    }
  }
  return Array.from(new Set([...latin, ...cjkBigrams]));
}

function computeStructuredTagScore(
  contract: PublicComponentContract,
  terms: string[],
): { score: number; matchedTags: string[] } {
  if (terms.length === 0) return { score: 0, matchedTags: [] };

  const haystackTags = [
    ...contract.interactionPrimitives,
    ...contract.visualTags,
    ...contract.variants,
    contract.category,
    contract.name,
    contract.displayName,
  ];

  const matchedTags: string[] = [];
  let hits = 0;

  for (const tag of haystackTags) {
    const normalizedTag = tag.toLowerCase();
    for (const term of terms) {
      if (normalizedTag.includes(term) || term.includes(normalizedTag)) {
        hits += 1;
        if (!matchedTags.includes(tag)) {
          matchedTags.push(tag);
        }
        break;
      }
    }
  }

  // Also check summary & useCases substring match for Chinese/English phrases
  const prose = `${contract.summary} ${contract.useCases.join(" ")}`.toLowerCase();
  let proseHits = 0;
  for (const term of terms) {
    if (prose.includes(term)) proseHits += 1;
  }

  const score = hits * 1.4 + (proseHits / Math.max(1, terms.length)) * 2.0;
  return { score, matchedTags: matchedTags.slice(0, 5) };
}

export class HybridRetriever {
  private readonly store: RegistryStore;
  private readonly embeddings: EmbeddingProvider;

  constructor(
    store: RegistryStore,
    embeddings: EmbeddingProvider = new NoopEmbeddingProvider(),
  ) {
    this.store = store;
    this.embeddings = embeddings;
  }

  async search(
    rawRequest: CapabilitySearchRequest,
  ): Promise<CapabilitySearchResponse> {
    const startedAt = performance.now();
    const request = CapabilitySearchRequestSchema.parse(rawRequest);

    // 1. Recall FTS5 & optional semantic embedding first to avoid full-table deserialization on large catalogs
    const ftsLimit = Math.max(80, request.limit * 16);
    const ftsMatches = this.store.searchFts(
      request.namespace,
      request.query,
      ftsLimit,
    );
    const [queryVector] = await this.embeddings.embed([request.query]);
    const hasQueryVector = Boolean(queryVector && queryVector.length > 0);

    let candidates: PublicComponentContract[];
    if (!hasQueryVector && ftsMatches.length > 0) {
      const narrowed = this.store.getPublicContractsByIds(
        request.namespace,
        ftsMatches.map((match) => match.id),
        request.filters,
      );
      if (
        narrowed.length > 0 &&
        (narrowed.length >= request.limit || ftsMatches.length < ftsLimit)
      ) {
        candidates = narrowed;
      } else {
        candidates = this.store.listPublicContractsByFilter(
          request.namespace,
          request.filters,
        );
      }
    } else {
      candidates = this.store.listPublicContractsByFilter(
        request.namespace,
        request.filters,
      );
    }

    if (candidates.length === 0) {
      return {
        namespace: request.namespace,
        query: request.query,
        cards: [],
        truncatedByTokenBudget: false,
        estimatedTokens: 0,
        latencyMs: Math.round((performance.now() - startedAt) * 100) / 100,
      };
    }

    const candidateMap = new Map<string, PublicComponentContract>();
    for (const c of candidates) {
      candidateMap.set(c.id, projectPublicContract(c));
    }

    // 2a. BM25 full-text rank index
    const bm25RankIndex = new Map<string, number>();
    let bm25Pos = 1;
    for (const match of ftsMatches) {
      if (candidateMap.has(match.id)) {
        bm25RankIndex.set(match.id, bm25Pos++);
      }
    }

    // 2b. Optional semantic vector recall
    const vectorRankIndex = new Map<string, number>();
    const vectorScores = new Map<string, number>();
    if (queryVector && queryVector.length > 0) {
      const storedVectors = this.store.getEmbeddings(
        request.namespace,
        Array.from(candidateMap.keys()),
      );
      const scored = storedVectors
        .map((rec) => ({
          id: rec.id,
          sim: cosineSimilarity(queryVector, rec.vector),
        }))
        .filter((r) => r.sim > 0.1)
        .sort((a, b) => b.sim - a.sim);

      scored.forEach((item, idx) => {
        vectorRankIndex.set(item.id, idx + 1);
        vectorScores.set(item.id, item.sim);
      });
    }

    // 2c. Structured tag / interaction-primitive match channel
    const terms = extractQueryTerms(request.query);
    const tagResults = new Map<string, { score: number; matchedTags: string[] }>();
    for (const c of candidates) {
      tagResults.set(c.id, computeStructuredTagScore(c, terms));
    }
    const tagRanking = Array.from(tagResults.entries())
      .filter(([, r]) => r.score > 0)
      .sort((a, b) => b[1].score - a[1].score);
    const tagRankIndex = new Map<string, number>();
    tagRanking.forEach(([id], idx) => tagRankIndex.set(id, idx + 1));

    // 3. Reciprocal Rank Fusion + Quality & Stack Compatibility Weighting
    const scoredCards: CapabilityCard[] = [];

    for (const contract of candidates) {
      const bm25Rank = bm25RankIndex.get(contract.id);
      const vecRank = vectorRankIndex.get(contract.id);
      const tagRank = tagRankIndex.get(contract.id);
      const tagInfo = tagResults.get(contract.id);

      // Skip totally unrelated items unless all channels are empty
      if (bm25Rank === undefined && vecRank === undefined && tagRank === undefined) {
        continue;
      }

      let rrfScore = 0;
      const matchReasons: string[] = [];

      if (bm25Rank !== undefined) {
        rrfScore += 1.0 / (RRF_K + bm25Rank);
        matchReasons.push(`BM25 rank #${bm25Rank}`);
      }
      if (vecRank !== undefined) {
        rrfScore += 1.15 / (RRF_K + vecRank);
        const sim = vectorScores.get(contract.id) ?? 0;
        matchReasons.push(`Semantic similarity ${(sim * 100).toFixed(0)}%`);
      }
      if (tagRank !== undefined && tagInfo) {
        rrfScore += 0.9 / (RRF_K + tagRank);
        if (tagInfo.matchedTags.length > 0) {
          matchReasons.push(`Matched traits: ${tagInfo.matchedTags.join(", ")}`);
        }
      }

      // Quality multiplier (0.85x to 1.15x)
      const qualityMultiplier = 0.85 + (contract.qualityScore / 100) * 0.3;

      // Stack alignment multiplier
      let stackMultiplier = 1.0;
      if (request.preferredStack) {
        if (
          request.preferredStack.framework &&
          contract.framework === request.preferredStack.framework
        ) {
          stackMultiplier += 0.1;
          matchReasons.push(`Framework match (${contract.framework})`);
        }
        if (
          request.preferredStack.styleSystem &&
          contract.styleSystem === request.preferredStack.styleSystem
        ) {
          stackMultiplier += 0.08;
        }
        if (request.preferredStack.allowedExternalPackages?.length) {
          const allowed = new Set(request.preferredStack.allowedExternalPackages);
          const allAllowed = contract.externalPackageNames.every((pkg) =>
            allowed.has(pkg),
          );
          if (allAllowed) {
            stackMultiplier += 0.07;
            matchReasons.push("Compatible dependencies");
          }
        }
      }

      const finalScore =
        Math.round(rrfScore * qualityMultiplier * stackMultiplier * 10_000) /
        10_000;

      scoredCards.push({
        contract: projectPublicContract(contract),
        score: finalScore,
        matchReasons,
      });
    }

    scoredCards.sort(
      (a, b) =>
        b.score - a.score ||
        b.contract.qualityScore - a.contract.qualityScore ||
        a.contract.id.localeCompare(b.contract.id),
    );

    // 4. Token-budget trimming & Top-K limit
    const selected: CapabilityCard[] = [];
    let usedTokens = 0;
    let truncatedByTokenBudget = false;

    for (const card of scoredCards.slice(0, request.limit)) {
      const cardTokens = estimateJsonTokens(card);
      if (selected.length > 0 && usedTokens + cardTokens > request.maxTokens) {
        truncatedByTokenBudget = true;
        break;
      }
      selected.push(card);
      usedTokens += cardTokens;
    }

    return {
      namespace: request.namespace,
      query: request.query,
      cards: selected,
      truncatedByTokenBudget,
      estimatedTokens: usedTokens,
      latencyMs: Math.round((performance.now() - startedAt) * 100) / 100,
    };
  }
}
