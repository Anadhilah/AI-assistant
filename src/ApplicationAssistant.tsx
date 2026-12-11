import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Bot, LoaderCircle, Mic, Send, Square, UserRound, Volume2, VolumeX, X } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { useOrganisation } from './lib/organisation'
import { localDateKey } from './lib/date'

type PendingAction = {
  id: string
  type: string
  preview: {
    title?: string
    summary?: string
    destructive?: boolean
    details?: Record<string, unknown>
  }
  expires_at: string
  status?: 'pending' | 'applied' | 'cancelled'
}
type Message = {
  role: 'user' | 'assistant'
  text: string
  provider?: string
  model?: string
}
type VoiceState = 'requesting' | 'recording' | 'transcribing' | 'review' | 'sending' | 'response'
type ModelOption = 'openrouter/free' | 'qwen/qwen3-14b:free'
type AssistantResponse = {
  reply: string
  provider: string
  model: string
  pendingAction?: PendingAction
  navigation?: { path: string }
}

function isModel(value: string): value is ModelOption {
  return value === 'openrouter/free' || value === 'qwen/qwen3-14b:free'
}

async function functionErrorMessage(error: { name?: string; message: string; context?: unknown }, functionName: string) {
  if (error.context instanceof Response) {
    try {
      const body: unknown = await error.context.clone().json()
      if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') return body.error
    } catch {
      return error.message
    }
  }
  if (error.name === 'FunctionsFetchError') {
    return `Could not connect to the "${functionName}" Edge Function. Confirm it is deployed to the same Supabase project as VITE_SUPABASE_URL. If it is deployed, check the browser network/CORS errors and that project's Edge Function logs.`
  }
  return error.message
}

function actionDetailText(value: unknown) {
  if (value === null || value === undefined || value === '') return 'Not provided'
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

function ApplicationAssistant({ user }: { user: User }) {
  const { activeOrganisation, settings } = useOrganisation()
  const navigate = useNavigate()
  const location = useLocation()
  const client = supabase
  const [input, setInput] = useState('')
  const [model, setModel] = useState<ModelOption>('openrouter/free')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [actions, setActions] = useState<PendingAction[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [voiceState, setVoiceState] = useState<VoiceState>('requesting')
  const [voiceTranscript, setVoiceTranscript] = useState('')
  const [voiceResponse, setVoiceResponse] = useState('')
  const [voiceError, setVoiceError] = useState('')
  const [speaking, setSpeaking] = useState(false)
  const [muted, setMuted] = useState(false)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const voiceSessionRef = useRef(0)
  const speechGenerationRef = useRef(0)
  const voiceLaunchHandledRef = useRef(false)
  const startVoiceRef = useRef<(() => Promise<void>) | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!client) return
    let active = true
    const loadHistory = async () => {
      setHistoryLoading(true)
      setError('')
      try {
        const [conversationResult, actionResult] = await Promise.all([
          client.from('conversations').select('id')
            .eq('user_id', user.id).eq('conversation_type', 'application_assistant')
            .order('updated_at', { ascending: false }).limit(1).maybeSingle(),
          client.from('assistant_pending_actions').select('id,action_type,preview,expires_at,status')
            .eq('user_id', user.id).eq('status', 'pending').gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false }).limit(20),
        ])
        const conversation = conversationResult.data
        const conversationError = conversationResult.error
        if (conversationError) throw new Error(`Could not load assistant history: ${conversationError.message}`)
        if (actionResult.error) throw new Error(`Could not load pending assistant actions: ${actionResult.error.message}`)
        const loadedActions = (actionResult.data ?? []).map(row => ({
          id: row.id,
          type: row.action_type,
          preview: row.preview as PendingAction['preview'],
          expires_at: row.expires_at,
          status: 'pending' as const,
        }))
        if (!conversation) {
          if (active) {
            setConversationId(null)
            setMessages([])
            setActions(loadedActions)
          }
          return
        }
        const messageResult = await client.from('messages').select('role,content,provider,model')
            .eq('conversation_id', conversation.id).eq('user_id', user.id)
            .order('created_at', { ascending: false }).limit(50)
        if (messageResult.error) throw new Error(`Could not load assistant messages: ${messageResult.error.message}`)
        if (!active) return
        setConversationId(conversation.id)
        setMessages((messageResult.data ?? []).reverse()
          .filter(row => row.role === 'user' || row.role === 'assistant')
          .map(row => ({
            role: row.role as Message['role'],
            text: row.content,
            ...(row.provider ? { provider: row.provider } : {}),
            ...(row.model ? { model: row.model } : {}),
          })))
        setActions(loadedActions)
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unexpected error loading assistant history.')
      } finally {
        if (active) setHistoryLoading(false)
      }
    }
    void loadHistory()
    return () => { active = false }
  }, [client, user.id])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, actions, sending])

  useEffect(() => () => {
    voiceSessionRef.current += 1
    speechGenerationRef.current += 1
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    streamRef.current?.getTracks().forEach(track => track.stop())
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }, [])

  const stopSpeaking = () => {
    speechGenerationRef.current += 1
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    setSpeaking(false)
  }

  const speakText = (value: string) => {
    if (muted) return
    if (!('speechSynthesis' in window)) {
      setVoiceError('Read-aloud is not supported in this browser.')
      return
    }
    const generation = speechGenerationRef.current + 1
    speechGenerationRef.current = generation
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(value)
    utterance.lang = 'en-GH'
    utterance.onend = () => {
      if (speechGenerationRef.current === generation) setSpeaking(false)
    }
    utterance.onerror = event => {
      if (speechGenerationRef.current !== generation) return
      setSpeaking(false)
      if (event.error === 'canceled' || event.error === 'interrupted') return
      setVoiceError('The browser could not read this reply aloud.')
    }
    setSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }

  const saveMessage = async (conversation: string, message: Message) => {
    if (!client) throw new Error('Supabase is not configured.')
    const { error: saveError } = await client.from('messages').insert({
      conversation_id: conversation,
      user_id: user.id,
      organisation_id: activeOrganisation?.id,
      role: message.role,
      content: message.text,
      provider: message.provider ?? null,
      model: message.model ?? null,
    })
    if (saveError) throw new Error(`Could not save assistant history: ${saveError.message}`)
  }

  const send = async (rawText = input) => {
    const content = rawText.trim()
    if (!content || sending || historyLoading) return null
    if (!client) {
      setError('Supabase is not configured. Add its URL and anon key, then restart the app.')
      return null
    }
    setSending(true)
    setError('')
    let activeConversation = conversationId
    try {
      if (!activeConversation) {
        const { data, error: createError } = await client.from('conversations')
          .insert({
            user_id: user.id,
            organisation_id: activeOrganisation?.id,
            title: 'Application Assistant',
            conversation_type: 'application_assistant',
            conversation_date: localDateKey(),
          })
          .select('id')
          .single()
        if (createError) throw new Error(`Could not start assistant history: ${createError.message}`)
        activeConversation = data.id
        setConversationId(data.id)
      }
      const currentConversationId = activeConversation
      if (!currentConversationId) throw new Error('Could not determine the current assistant conversation.')
      const userMessage: Message = { role: 'user', text: content }
      const previousMessages = messages
      const { data, error: invokeError } = await client.functions.invoke<AssistantResponse>('application-assistant', {
        body: {
          organisation_id: activeOrganisation?.id,
          operation: 'chat',
          model,
          today: localDateKey(),
          messages: [...previousMessages, userMessage].slice(-20).map(message => ({ role: message.role, content: message.text })),
        },
      })
      if (invokeError) throw new Error(await functionErrorMessage(invokeError, 'application-assistant'))
      if (!data || typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('The assistant returned an empty reply.')
      const assistantMessage: Message = {
        role: 'assistant',
        text: data.reply.trim(),
        ...(typeof data.provider === 'string' ? { provider: data.provider } : {}),
        ...(typeof data.model === 'string' ? { model: data.model } : {}),
      }
      if (data.pendingAction) setActions(current => [data.pendingAction!, ...current.filter(action => action.id !== data.pendingAction?.id)])
      await saveMessage(currentConversationId, userMessage)
      await saveMessage(currentConversationId, assistantMessage)
      const { error: updateError } = await client.from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', currentConversationId)
        .eq('user_id', user.id)
      if (updateError) throw new Error(`The reply was saved, but assistant history could not be updated: ${updateError.message}`)
      setMessages(current => [...current, userMessage, assistantMessage])
      setInput('')
      if (data.navigation && typeof data.navigation.path === 'string') {
        navigate(data.navigation.path)
      }
      return assistantMessage.text
    } catch (sendError) {
      const message = sendError instanceof Error ? sendError.message : 'Unexpected application assistant error.'
      setError(message)
      if (voiceOpen) setVoiceError(message)
      return null
    } finally {
      setSending(false)
    }
  }

  const submitVoiceTranscript = async (transcript: string, sessionId: number) => {
    setVoiceTranscript(transcript)
    setVoiceState('sending')
    const reply = await send(transcript)
    if (voiceSessionRef.current !== sessionId) return
    if (!reply) {
      setVoiceState('review')
      return
    }
    setVoiceResponse(reply)
    setVoiceState('response')
    speakText(reply)
  }

  const submitText = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void send()
  }

  const handleAction = async (actionId: string, operation: 'confirm' | 'cancel') => {
    if (!client || sending) return
    setSending(true)
    setError('')
    try {
      const { data, error: invokeError } = await client.functions.invoke<{
        success: boolean
        result?: { type?: string; record?: { id?: string; title?: string }; id?: string; deleted?: boolean; status?: string }
      }>('application-assistant', { body: { organisation_id: activeOrganisation?.id, operation, action_id: actionId } })
      if (invokeError) throw new Error(await functionErrorMessage(invokeError, 'application-assistant'))
      if (!data?.success) throw new Error('The server did not confirm the requested action.')
      const status = operation === 'confirm' ? 'applied' : 'cancelled'
      setActions(current => current.map(action => action.id === actionId ? { ...action, status } : action))
      const result = data.result
      let confirmation = operation === 'cancel' ? 'Cancelled. No changes were made.' : 'Confirmed and applied.'
      let reportPath: string | null = null
      if (operation === 'confirm' && result?.type === 'activity') confirmation = result.deleted ? 'The activity was permanently deleted.' : 'The activity record was updated.'
      if (operation === 'confirm' && result?.type === 'event_schedule') confirmation = 'The event schedule was saved.'
      if (operation === 'confirm' && result?.type === 'event_occurrence') confirmation = 'The event occurrence was updated.'
      if (operation === 'confirm' && result?.type === 'report') {
        confirmation = 'The report change was saved.'
        const reportId = result.record?.id ?? result.id
        if (reportId) reportPath = `/reports?reportId=${encodeURIComponent(reportId)}`
      }
      const answer: Message = { role: 'assistant', text: confirmation, provider: 'Supabase', model: 'Application data' }
      if (conversationId) await saveMessage(conversationId, answer)
      setMessages(current => [...current, answer])
      if (reportPath) {
        navigate(reportPath)
      }
      if (voiceOpen) {
        setVoiceResponse(confirmation)
        setVoiceState('response')
        speakText(confirmation)
      }
    } catch (actionError) {
      const message = actionError instanceof Error ? actionError.message : 'Unexpected confirmation error.'
      setError(message)
      if (voiceOpen) setVoiceError(message)
    } finally {
      setSending(false)
    }
  }

  const transcribe = async (blob: Blob, sessionId: number) => {
    if (!client) {
      setVoiceError('Supabase is not configured.')
      setVoiceState('review')
      return
    }
    if (blob.size === 0 || blob.size > 25 * 1024 * 1024) {
      setVoiceError(blob.size === 0 ? 'The recording is empty. Try again.' : 'The recording is over 25 MB. Record a shorter message.')
      setVoiceState('review')
      return
    }
    setVoiceState('transcribing')
    setVoiceError('')
    try {
      const filename = blob.type.includes('mp4') ? 'voice-message.m4a' : 'voice-message.webm'
      const form = new FormData()
      form.append('file', blob, filename)
      const { data, error: invokeError } = await client.functions.invoke<{ transcript: string }>('transcribe-audio', { body: form })
      if (invokeError) throw new Error(await functionErrorMessage(invokeError, 'transcribe-audio'))
      if (!data || typeof data.transcript !== 'string' || !data.transcript.trim()) throw new Error('Speech transcription returned an empty result.')
      if (voiceSessionRef.current !== sessionId) return
      await submitVoiceTranscript(data.transcript.trim(), sessionId)
    } catch (transcriptionError) {
      if (voiceSessionRef.current !== sessionId) return
      setVoiceError(transcriptionError instanceof Error ? transcriptionError.message : 'Unexpected speech transcription error.')
      setVoiceState('review')
    }
  }

  const startVoice = async () => {
    if (sending) return
    setVoiceOpen(true)
    stopSpeaking()
    const sessionId = voiceSessionRef.current + 1
    voiceSessionRef.current = sessionId
    setVoiceState('requesting')
    setVoiceTranscript('')
    setVoiceResponse('')
    setVoiceError('')
    let acquiredStream: MediaStream | null = null
    let recorder: MediaRecorder | null = null
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Audio recording is not supported. Use a current browser over HTTPS or localhost.')
      }
      acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (voiceSessionRef.current !== sessionId) {
        acquiredStream.getTracks().forEach(track => track.stop())
        return
      }
      streamRef.current = acquiredStream
      chunksRef.current = []
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type))
      const createdRecorder = mimeType ? new MediaRecorder(acquiredStream, { mimeType }) : new MediaRecorder(acquiredStream)
      recorder = createdRecorder
      recorderRef.current = createdRecorder
      createdRecorder.ondataavailable = event => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      createdRecorder.onerror = () => {
        if (voiceSessionRef.current !== sessionId) return
        acquiredStream?.getTracks().forEach(track => track.stop())
        setVoiceError('Recording failed. Check microphone permissions and try again.')
        setVoiceState('review')
      }
      createdRecorder.onstop = () => {
        acquiredStream?.getTracks().forEach(track => track.stop())
        if (streamRef.current === acquiredStream) streamRef.current = null
        if (recorderRef.current === createdRecorder) recorderRef.current = null
        if (voiceSessionRef.current !== sessionId) return
        void transcribe(new Blob(chunksRef.current, { type: createdRecorder.mimeType || 'audio/webm' }), sessionId)
      }
      createdRecorder.start()
      setVoiceState('recording')
    } catch (startError) {
      acquiredStream?.getTracks().forEach(track => track.stop())
      if (streamRef.current === acquiredStream) streamRef.current = null
      if (recorderRef.current === recorder) recorderRef.current = null
      const name = startError instanceof Error ? startError.name : ''
      setVoiceError(name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'Microphone access was denied. Allow microphone access for this site and try again.'
        : startError instanceof Error ? startError.message : 'Could not start microphone recording.')
      setVoiceState('review')
    }
  }

  useEffect(() => {
    startVoiceRef.current = startVoice
  })

  useEffect(() => {
    const shouldStartVoice = typeof location.state === 'object'
      && location.state !== null
      && 'startVoiceAssistant' in location.state
      && location.state.startVoiceAssistant === true
    if (!shouldStartVoice) {
      voiceLaunchHandledRef.current = false
      return
    }
    if (voiceLaunchHandledRef.current) return
    voiceLaunchHandledRef.current = true
    if (startVoiceRef.current) void startVoiceRef.current()
    navigate(location.pathname, { replace: true, state: null })
  }, [location.key, location.pathname, location.state, navigate])

  const stopRecording = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
  }

  const closeVoice = () => {
    voiceSessionRef.current += 1
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    streamRef.current?.getTracks().forEach(track => track.stop())
    recorderRef.current = null
    streamRef.current = null
    chunksRef.current = []
    stopSpeaking()
    setVoiceOpen(false)
    setVoiceTranscript('')
    setVoiceResponse('')
    setVoiceError('')
  }

  const orbState = voiceError ? 'error'
    : voiceState === 'recording' ? 'listening'
      : voiceState === 'sending' || voiceState === 'transcribing' ? 'thinking'
        : voiceState === 'response' ? speaking ? 'speaking' : 'ready'
          : 'idle'
  const voiceStatus = voiceState === 'requesting' ? 'Requesting microphone permission…'
    : voiceState === 'recording' ? 'Listening. Speak naturally, then stop when finished.'
      : voiceState === 'transcribing' ? 'Transcribing your voice…'
        : voiceState === 'sending' ? 'Checking organisation data and preparing a response…'
          : voiceState === 'response' ? speaking ? 'Speaking your reply…' : 'Response ready'
            : voiceTranscript ? 'Could not send your request. Retry or switch to text.' : 'Could not transcribe. Try recording again.'

  return <div className={voiceOpen ? 'application-assistant-backdrop voice-mode-active' : 'application-assistant-page-wrap'}>
      <section className={`application-assistant-panel${voiceOpen ? ' voice-mode-active' : ' application-assistant-page'}`} role={voiceOpen ? 'dialog' : undefined} aria-modal={voiceOpen || undefined} aria-label="Application assistant">
        <header className="application-assistant-header">
          <div className="application-assistant-mark"><Bot size={21}/></div>
          <div className="application-assistant-heading"><strong>{settings?.assistant_name ?? activeOrganisation?.name ?? 'Organisation Assistant'}</strong><span>Search, manage, and navigate with approval</span></div>
          <select id="application-assistant-model" aria-label="AI model" value={model} onChange={event => { if (isModel(event.target.value)) setModel(event.target.value) }} disabled={sending}>
            <option value="openrouter/free">OpenRouter auto</option>
            <option value="qwen/qwen3-14b:free">Qwen3 14B (fallback)</option>
          </select>
        </header>
        <div className="app-assistant-messages" aria-live="polite">
          {historyLoading && <div className="app-assistant-loading"><LoaderCircle className="spin" size={15}/>Loading saved assistant history…</div>}
          {!historyLoading && messages.length === 0 && <div className="app-assistant-message assistant"><div className="app-assistant-message-avatar"><Bot size={14}/></div><div className="app-assistant-message-content"><p>Hi. Ask me to find organisation records, prepare a report, manage an event, or open a page. I’ll ask before changing records.</p></div></div>}
          {messages.map((message, index) => <div className={`app-assistant-message ${message.role}`} key={`${index}-${message.role}`}>
            <div className="app-assistant-message-avatar">{message.role === 'assistant' ? <Bot size={14}/> : <UserRound size={14}/>}</div>
            <div className="app-assistant-message-content"><p>{message.text}</p>{message.provider && message.model && <small className="app-assistant-message-model">{message.provider} · {message.model}</small>}</div>
          </div>)}
          {actions.map(action => <section className={`app-assistant-action${action.preview.destructive ? ' danger' : ''}`} key={action.id}>
            <h3>{action.preview.title ?? 'Confirm application action'}</h3>
            <p>{action.preview.summary}</p>
            {action.preview.details && <dl>{Object.entries(action.preview.details).filter(([key]) => key !== 'content').map(([key, value]) => <div key={key}><dt>{key.replaceAll('_', ' ')}</dt><dd>{actionDetailText(value)}</dd></div>)}</dl>}
            {typeof action.preview.details?.content === 'string' && <pre>{action.preview.details.content}</pre>}
            {action.status === 'applied' ? <p className="app-assistant-action-state">Confirmed and applied.</p>
              : action.status === 'cancelled' ? <p className="app-assistant-action-state">Cancelled. No changes were made.</p>
                : <div className="app-assistant-action-actions">
                  <button className={action.preview.destructive ? 'danger-button' : 'primary'} onClick={() => void handleAction(action.id, 'confirm')} disabled={sending}>{sending ? 'Working…' : action.preview.destructive ? 'Confirm action' : 'Confirm'}</button>
                  <button className="secondary" onClick={() => void handleAction(action.id, 'cancel')} disabled={sending}>Cancel</button>
                </div>}
          </section>)}
          {sending && <div className="app-assistant-loading"><LoaderCircle className="spin" size={15}/>Working with your organisation data…</div>}
          <div ref={messagesEndRef}/>
        </div>
        {error && <p className="form-error app-assistant-error" role="alert">{error}</p>}
        <form className="app-assistant-composer" onSubmit={submitText}>
          <textarea value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send() }
          }} placeholder="Ask or give an instruction…" aria-label="Message the application assistant" disabled={sending || historyLoading}/>
          <button className="mic" type="button" onClick={() => void startVoice()} aria-label="Switch to voice mode" disabled={sending || historyLoading}><Mic size={18}/></button>
          <button className="primary" type="submit" aria-label="Send message" disabled={sending || historyLoading || !input.trim()}><Send size={16}/></button>
        </form>
        {voiceOpen && <div className="app-assistant-voice-backdrop">
          <section className="voice-dialog app-assistant-voice" role="dialog" aria-modal="true" aria-labelledby="app-voice-title">
            <div className="voice-dialog-heading"><div><p className="eyebrow">VOICE CONTROL</p><h2 id="app-voice-title">Talk to the application assistant</h2></div><button className="icon-button" onClick={closeVoice} aria-label="Close voice mode"><X size={18}/></button></div>
            <div className={`voice-orb-stage ${orbState}`} aria-hidden="true"><div className="voice-orb-aura"/><div className="voice-orb"><div className="voice-orb-dots"><span/><span/><span/></div></div></div>
            <p className={`voice-status ${voiceState}`} role="status" aria-live="polite">{voiceStatus}</p>
            {voiceState === 'recording' && <button className="primary full voice-main-action" onClick={stopRecording}><Square size={15}/>Stop & send</button>}
            {voiceState === 'transcribing' && <div className="voice-progress"><LoaderCircle className="spin" size={18}/>Converting speech to text…</div>}
            {voiceState === 'review' && <div className="voice-actions"><button className="primary" onClick={() => voiceTranscript
              ? void submitVoiceTranscript(voiceTranscript, voiceSessionRef.current)
              : void startVoice()} disabled={sending}>
              <Mic size={15}/>{voiceTranscript ? 'Retry request' : 'Try microphone again'}
            </button></div>}
            {voiceState === 'sending' && <div className="voice-progress"><LoaderCircle className="spin" size={18}/>Retrieving organisation data securely…</div>}
            {voiceState === 'response' && <div className="voice-actions">
              <button className="secondary" onClick={() => { const next = !muted; setMuted(next); if (next) stopSpeaking(); else speakText(voiceResponse) }}>{muted ? <VolumeX size={15}/> : <Volume2 size={15}/>} {muted ? 'Unmute' : 'Mute'}</button>
              {speaking && <button className="secondary" onClick={stopSpeaking}><Square size={14}/>Interrupt</button>}
              <button className="primary" onClick={() => void startVoice()} disabled={sending}><Mic size={15}/>Ask another</button>
            </div>}
            {voiceError && <p className="form-error voice-error" role="alert">{voiceError}</p>}
            <div className="voice-dialog-footer"><span>Speak, then stop to send your request.</span><button className="text-button" onClick={closeVoice}>Switch to text</button></div>
          </section>
        </div>}
      </section>
  </div>
}

export default ApplicationAssistant
