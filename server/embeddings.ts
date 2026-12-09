export const EMBEDDING_DIMENSIONS = 768 // Antal värden i varje textvektor
export const LEXICAL_EMBEDDING_MODEL = 'studyloop-lexical-v1'

export interface TextEmbeddingProvider {
  readonly modelId: string
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>
}

type OpenAiEmbeddingResponse = {
  data?: Array<{ index?: number; embedding?: number[] }>
  error?: { message?: string }
}

function abortSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(20_000)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function createOpenAiEmbeddingProvider(apiKey: string): TextEmbeddingProvider { // Skapar textvektorer via OpenAI
  return {
    modelId: 'openai:text-embedding-3-small:768',
    async embed(texts, signal) {
      if (!texts.length) return []
      const response = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'text-embedding-3-small',
          dimensions: EMBEDDING_DIMENSIONS,
          input: texts,
          encoding_format: 'float',
        }),
        signal: abortSignal(signal),
      })
      if (!response.ok) {
        // Visa inte leverantörens felsvar eftersom det kan innehålla känsliga uppgifter.
        throw new Error(`Embeddingstjänsten svarade med HTTP ${response.status}.`)
      }
      const payload = await response.json() as OpenAiEmbeddingResponse
      const indexed = (payload.data ?? []).map((item, fallbackIndex) => ({
        index: Number.isInteger(item.index) ? item.index! : fallbackIndex,
        embedding: item.embedding,
      })).sort((left, right) => left.index - right.index)
      if (indexed.length !== texts.length || indexed.some((item, index) => item.index !== index || !Array.isArray(item.embedding))) {
        throw new Error('Embeddingstjänsten returnerade ett oväntat antal vektorer.')
      }
      return indexed.map((item) => item.embedding!)
    },
  }
}

/** Returns null when optional semantic search is not configured. */
export function getTextEmbeddingProvider(): TextEmbeddingProvider | null { // Aktiverar vektorsökning om nyckeln finns
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  return apiKey ? createOpenAiEmbeddingProvider(apiKey) : null
}
