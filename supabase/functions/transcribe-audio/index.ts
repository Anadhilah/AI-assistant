const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)
  if (!request.headers.get('Authorization')?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in before transcribing a voice message.' }, 401)
  }

  const apiKey = Deno.env.get('GROQ_API_KEY')?.trim()
  if (!apiKey) return jsonResponse({ error: 'GROQ_API_KEY is not configured in Supabase Edge Function secrets.' }, 500)

  let audio: FormDataEntryValue | null
  try {
    audio = (await request.formData()).get('file')
  } catch {
    return jsonResponse({ error: 'Upload a voice recording as multipart form data.' }, 400)
  }
  if (!(audio instanceof File) || audio.size === 0) {
    return jsonResponse({ error: 'The voice recording is empty or missing.' }, 400)
  }
  if (audio.size > 25 * 1024 * 1024) {
    return jsonResponse({ error: 'The recording exceeds Groq Whisper’s 25 MB file limit. Please record a shorter message.' }, 413)
  }

  let response: Response
  try {
    const form = new FormData()
    form.set('file', audio, audio.name || 'voice-message.webm')
    form.set('model', 'whisper-large-v3-turbo')
    form.set('response_format', 'json')
    response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    })
  } catch {
    return jsonResponse({ error: 'Could not reach Groq transcription. Check the Edge Function network and try again.' }, 502)
  }

  if (!response.ok) {
    console.error(`Groq transcription returned HTTP ${response.status}.`)
    const status = response.status === 401 || response.status === 403 ? 502 : response.status
    const error = status === 429
      ? 'Groq transcription is temporarily rate-limited. Please try again shortly.'
      : 'Groq could not transcribe this recording. Check the audio format and try a shorter clip.'
    return jsonResponse({ error }, status)
  }

  let result: unknown
  try {
    result = await response.json()
  } catch {
    return jsonResponse({ error: 'Groq returned an invalid transcription response.' }, 502)
  }
  if (typeof result !== 'object' || result === null || !('text' in result) || typeof result.text !== 'string' || !result.text.trim()) {
    return jsonResponse({ error: 'No speech was detected in the recording. Please try again.' }, 422)
  }

  return jsonResponse({ transcript: result.text.trim() })
})
