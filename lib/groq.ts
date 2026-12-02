type GroqMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

type GroqChatRequest = {
  messages: GroqMessage[]
  max_tokens?: number
  temperature?: number
  response_format?: { type: 'json_object' }
}

const DEFAULT_MODEL = 'openai/gpt-oss-20b'
const FALLBACK_MODELS = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b']

export async function createGroqChatCompletion(apiKey: string, request: GroqChatRequest) {
  const preferredModel = process.env.GROQ_MODEL?.trim() || DEFAULT_MODEL
  const models = [...new Set([preferredModel, ...FALLBACK_MODELS])]
  let lastNotFound: Response | null = null

  for (const model of models) {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ ...request, model }),
      cache: 'no-store',
    })

    if (response.status !== 404) return response

    console.warn(`Groq model unavailable (${response.status}); trying the next fallback.`)
    lastNotFound = response
  }

  if (!lastNotFound) throw new Error('Groq model fallback list is empty.')
  return lastNotFound
}
