export interface EmbeddingProvider {
  readonly name: string;
  embed(texts: string[]): Promise<number[][]>;
}

/**
 * Default zero-external-key provider. Signals the HybridRetriever to rely on
 * bilingual BM25 + structured facet/tag/interaction scoring.
 */
export class NoopEmbeddingProvider implements EmbeddingProvider {
  readonly name = "noop";

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map(() => []);
  }
}

export interface OpenAICompatEmbeddingOptions {
  endpointUrl: string;
  apiKey: string;
  model: string;
  timeoutMs?: number;
}

/**
 * Pluggable OpenAI-compatible Embeddings adapter (works with Voyage AI,
 * OpenAI, Alibaba DashScope, Jina, local vLLM/TEI, etc.).
 */
export class OpenAICompatEmbeddingProvider implements EmbeddingProvider {
  readonly name: string;
  private readonly options: OpenAICompatEmbeddingOptions;

  constructor(options: OpenAICompatEmbeddingOptions) {
    this.options = options;
    this.name = `http:${options.model}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.options.timeoutMs ?? 15_000,
    );

    try {
      const res = await fetch(this.options.endpointUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.options.model,
          input: texts,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const body = await res.text();
        throw new Error(
          `Embedding endpoint returned ${res.status}: ${body.slice(0, 300)}`,
        );
      }

      const json = (await res.json()) as {
        data: Array<{ index: number; embedding: number[] }>;
      };

      const sorted = [...json.data].sort((a, b) => a.index - b.index);
      return sorted.map((item) => item.embedding);
    } finally {
      clearTimeout(timer);
    }
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i]!;
    const vb = b[i]!;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
