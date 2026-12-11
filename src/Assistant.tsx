import { useEffect, useRef, useState } from 'react'
import { Bot, LoaderCircle, Mic, Square, UserRound, Volume2, VolumeX, X } from 'lucide-react'
import type { User } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { formatDate, localDateKey } from './lib/date'
import { useOrganisation } from './lib/organisation'

type ActivityRecordData = {
  id: string
  title: string
  category: string
  facility: string | null
  description: string | null
  activity_date: string
  start_time: string | null
  end_time: string | null
  participants: number | null
  organisation: string | null
  challenges: string | null
  additional_notes: string | null
  status: 'draft' | 'confirmed' | 'archived'
  updated_at: string
}
type ActivityFields = Omit<ActivityRecordData, 'id' | 'status' | 'updated_at'>
type ActivityAction =
  | { type: 'create'; activity: ActivityFields }
  | { type: 'update'; activity_id: string; current: ActivityRecordData; changes: Partial<ActivityFields> }
  | { type: 'delete'; activity_id: string; current: ActivityRecordData }
type ChatMessage = { role: 'user' | 'assistant'; text: string; provider?: string; model?: string; action?: ActivityAction | null; actionStatus?: 'confirmed' | 'cancelled' }
type VoiceState = 'requesting' | 'recording' | 'transcribing' | 'review' | 'sending' | 'response'
type AiTarget = 'auto' | 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite' | 'qwen-openrouter' | 'openrouter-free'
function isAiTarget(value: string): value is AiTarget {
  return value === 'auto' || value === 'gemini-4-hydrogen' || value === 'gemini-3.5-flash-lite' || value === 'qwen-openrouter' || value === 'openrouter-free'
}
function Assistant({ user }: { user: User }) {
  const { activeOrganisation, settings } = useOrganisation()
  const [input, setInput] = useState('')
  const [target, setTarget] = useState<AiTarget>('auto')
  const [conversationDate, setConversationDate] = useState(() => localDateKey())
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [voiceState, setVoiceState] = useState<VoiceState>('requesting')
  const [voiceTranscript, setVoiceTranscript] = useState('')
  const [voiceResponse, setVoiceResponse] = useState('')
  const [voiceError, setVoiceError] = useState('')
  const [speaking, setSpeaking] = useState(false)
  const [voiceActionIndex, setVoiceActionIndex] = useState<number | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const voiceSessionRef = useRef(0)
  const client = supabase

  useEffect(() => () => {
    voiceSessionRef.current += 1
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    streamRef.current?.getTracks().forEach(track => track.stop())
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }, [])

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    setSpeaking(false)
  }

  const speakText = (text: string) => {
    if (!('speechSynthesis' in window)) {
      setVoiceError('Read-aloud is not supported in this browser.')
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-GH'
    utterance.onend = () => setSpeaking(false)
    utterance.onerror = () => {
      setSpeaking(false)
      setVoiceError('The browser could not read this reply aloud.')
    }
    setSpeaking(true)
    window.speechSynthesis.speak(utterance)
  }

  useEffect(() => {
    if (!client) return
    let active = true

    const loadConversation = async () => {
      try {
        const { data: conversation, error: conversationError } = await client
          .from('conversations')
          .select('id')
          .eq('user_id', user.id)
          .eq('conversation_type', 'daily_log')
          .eq('conversation_date', conversationDate)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (conversationError) throw new Error(`Could not load this day's conversation: ${conversationError.message}`)
        if (!conversation) return

        const pageSize = 1000
        const { data: firstPage, count, error: messageError } = await client
          .from('messages')
          .select('role,content,provider,model', { count: 'exact' })
          .eq('conversation_id', conversation.id)
          .eq('user_id', user.id)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(0, pageSize - 1)
        if (messageError) throw new Error(`Could not load saved messages: ${messageError.message}`)
        if (firstPage === null || count === null) throw new Error('Supabase returned an incomplete conversation history.')
        const allMessages = firstPage
        for (let offset = pageSize; offset < count; offset += pageSize) {
          const { data, error: pageError } = await client
            .from('messages')
            .select('role,content,provider,model')
            .eq('conversation_id', conversation.id)
            .eq('user_id', user.id)
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(offset, offset + pageSize - 1)
          if (pageError) throw new Error(`Could not load saved messages: ${pageError.message}`)
          if (data === null) throw new Error('Supabase returned an incomplete conversation history page.')
          allMessages.push(...data)
        }
        if (!active) return

        setConversationId(conversation.id)
        setMessages(allMessages
          .filter(message => message.role === 'user' || message.role === 'assistant')
          .map(message => ({
            role: message.role,
            text: message.content,
            ...(typeof message.provider === 'string' ? { provider: message.provider } : {}),
            ...(typeof message.model === 'string' ? { model: message.model } : {}),
          })))
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unexpected error loading saved messages.')
      } finally {
        if (active) setHistoryLoading(false)
      }
    }

    void loadConversation()
    return () => { active = false }
  }, [client, conversationDate, user.id])

  const send = async (prompt = input, voiceSessionId?: number) => {
    const text = prompt.trim()
    if (!text || sending || historyLoading) return
    if (!client) {
      setError('Supabase is not configured. Add its URL and anon key, then restart the app.')
      return
    }

    setSending(true)
    setError('')
    if (voiceSessionId !== undefined) setVoiceState('sending')
    try {
      let activeConversationId = conversationId
      if (!activeConversationId) {
        const { data, error: conversationError } = await client
          .from('conversations')
          .insert({ user_id: user.id, organisation_id: activeOrganisation?.id, title: `Daily log ${conversationDate}`, conversation_type: 'daily_log', conversation_date: conversationDate })
          .select('id')
          .single()
        if (conversationError) throw new Error(`Could not create this day's conversation: ${conversationError.message}`)
        activeConversationId = data.id
        setConversationId(data.id)
      }

      const nextMessages: ChatMessage[] = [...messages, { role: 'user', text }]
      const { error: saveUserError } = await client.from('messages').insert({
        conversation_id: activeConversationId,
        user_id: user.id,
        organisation_id: activeOrganisation?.id,
        role: 'user',
        content: text,
      })
      if (saveUserError) throw new Error(`Could not save your message: ${saveUserError.message}`)

      setMessages(nextMessages)
      setInput('')
      const { error: updateConversationError } = await client
        .from('conversations')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', activeConversationId)
        .eq('user_id', user.id)
      if (updateConversationError) throw new Error(`Your message was saved, but the conversation date could not be updated: ${updateConversationError.message}`)
      const { data, error: invokeError } = await client.functions.invoke<{
        reply: string
        provider: string
        model: string
        action: ActivityAction | null
      }>('gemini-chat', {
        body: {
          organisation_id: activeOrganisation?.id,
          target: voiceSessionId === undefined ? target : 'qwen-openrouter',
          activityAssistant: true,
          today: localDateKey(),
          messages: nextMessages.map(message => ({
            role: message.role,
            content: message.text,
          })),
        },
      })
      if (invokeError) {
        let message = invokeError.message
        if ('context' in invokeError && invokeError.context instanceof Response) {
          const responseBody: unknown = await invokeError.context.clone().json().catch(() => null)
          if (responseBody && typeof responseBody === 'object' && 'error' in responseBody && typeof responseBody.error === 'string') {
            message = responseBody.error
          }
        }
        throw new Error(message)
      }
      if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
        throw new Error('The AI provider returned an empty reply. Please try again.')
      }
      if (typeof data.provider !== 'string' || typeof data.model !== 'string') {
        throw new Error('The AI provider returned an incomplete response. Please try again.')
      }

      const assistantMessage: ChatMessage = {
        role: 'assistant',
        text: data.reply.trim(),
        provider: data.provider,
        model: data.model,
        action: data.action ?? null,
      }
      setMessages(current => [...current, assistantMessage])
      if (voiceSessionId !== undefined && voiceSessionRef.current === voiceSessionId) {
        setVoiceResponse(assistantMessage.text)
        setVoiceActionIndex(nextMessages.length)
        setVoiceState('response')
        speakText(assistantMessage.text)
      }
      const { error: saveAssistantError } = await client.from('messages').insert({
        conversation_id: activeConversationId,
        user_id: user.id,
        organisation_id: activeOrganisation?.id,
        role: 'assistant',
        content: assistantMessage.text,
        provider: assistantMessage.provider,
        model: assistantMessage.model,
      })
      if (saveAssistantError) {
        setError(`The reply was generated but could not be saved to your daily conversation: ${saveAssistantError.message}`)
        if (voiceSessionId !== undefined && voiceSessionRef.current === voiceSessionId) {
          setVoiceError('The reply was received but could not be saved to the daily conversation.')
        }
      }
    } catch (sendError) {
      const message = sendError instanceof Error ? sendError.message : 'Unexpected error while contacting the AI provider.'
      setError(message)
      if (voiceSessionId !== undefined && voiceSessionRef.current === voiceSessionId) {
        setVoiceError(message)
        setVoiceState('review')
      }
    } finally {
      setSending(false)
    }
  }

  const changeConversationDate = (date: string) => {
    if (input.trim()) {
      setError('Send or clear your unsent message before changing the conversation date.')
      return
    }
    if (!date) {
      setError('Choose a valid date for the conversation.')
      return
    }
    if (date === conversationDate) return
    setHistoryLoading(true)
    setConversationId(null)
    setMessages([])
    setError('')
    setConversationDate(date)
  }

  const confirmActivityAction = async (messageIndex: number) => {
    if (!client || sending) return
    const proposal = messages[messageIndex]?.action
    if (!proposal) return
    setSending(true)
    setError('')
    try {
      const { data, error: invokeError } = await client.functions.invoke<{
        success: boolean
        actionType: 'create' | 'update' | 'delete'
      }>('gemini-chat', { body: { organisation_id: activeOrganisation?.id, operation: 'confirm-activity-action', action: proposal } })
      if (invokeError) {
        let message = invokeError.message
        if ('context' in invokeError && invokeError.context instanceof Response) {
          const responseBody: unknown = await invokeError.context.clone().json().catch(() => null)
          if (responseBody && typeof responseBody === 'object' && 'error' in responseBody && typeof responseBody.error === 'string') {
            message = responseBody.error
          }
        }
        throw new Error(message)
      }
      if (!data?.success) throw new Error('The activity change was not confirmed by the server.')
      const confirmation = data.actionType === 'create'
        ? 'The activity was saved to Supabase.'
        : data.actionType === 'update'
          ? 'The activity was updated in Supabase.'
          : 'The activity was deleted from Supabase.'
      setMessages(current => [
        ...current.map((message, index) => index === messageIndex ? { ...message, actionStatus: 'confirmed' as const } : message),
        { role: 'assistant', text: confirmation, provider: 'Supabase', model: 'Activity records' },
      ])
      if (voiceOpen) {
        setVoiceResponse(confirmation)
        setVoiceState('response')
        speakText(confirmation)
      }
    } catch (actionError) {
      const message = actionError instanceof Error ? actionError.message : 'Unexpected error confirming the activity change.'
      setError(message)
      if (voiceOpen) setVoiceError(message)
    } finally {
      setSending(false)
    }
  }

  const cancelActivityAction = (messageIndex: number) => {
    setMessages(current => current.map((message, index) =>
      index === messageIndex ? { ...message, actionStatus: 'cancelled' } : message,
    ))
  }

  const transcribeAudio = async (blob: Blob, sessionId: number) => {
    if (!client) {
      setVoiceError('Supabase is not configured. Add its URL and anon key, then restart the app.')
      setVoiceState('review')
      return
    }
    if (blob.size === 0) {
      setVoiceError('The recording is empty. Record a message and try again.')
      setVoiceState('review')
      return
    }
    if (blob.size > 25 * 1024 * 1024) {
      setVoiceError('The recording exceeds Groq Whisper’s 25 MB file limit. Record a shorter message.')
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
      if (invokeError) {
        let message = invokeError.message
        if ('context' in invokeError && invokeError.context instanceof Response) {
          const responseBody: unknown = await invokeError.context.clone().json().catch(() => null)
          if (responseBody && typeof responseBody === 'object' && 'error' in responseBody && typeof responseBody.error === 'string') {
            message = responseBody.error
          }
        }
        throw new Error(message)
      }
      if (!data || typeof data.transcript !== 'string' || !data.transcript.trim()) {
        throw new Error('Groq returned an empty transcript. Please record the message again.')
      }
      if (voiceSessionRef.current !== sessionId) return
      setVoiceTranscript(data.transcript.trim())
      setVoiceState('review')
    } catch (transcriptionError) {
      if (voiceSessionRef.current !== sessionId) return
      setVoiceError(transcriptionError instanceof Error ? transcriptionError.message : 'Unexpected error transcribing the recording.')
      setVoiceState('review')
    }
  }

  const startVoice = async () => {
    if (sending) return
    stopSpeaking()
    const sessionId = voiceSessionRef.current + 1
    voiceSessionRef.current = sessionId
    setVoiceOpen(true)
    setVoiceState('requesting')
    setVoiceTranscript('')
    setVoiceResponse('')
    setVoiceError('')
    setVoiceActionIndex(null)
    let stream: MediaStream | null = null
    let recorder: MediaRecorder | null = null

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Audio recording is not supported in this browser. Use a current version of Chrome or Edge over HTTPS or localhost.')
      }
      const acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream = acquiredStream
      if (voiceSessionRef.current !== sessionId) {
        acquiredStream.getTracks().forEach(track => track.stop())
        return
      }
      streamRef.current = acquiredStream
      audioChunksRef.current = []
      const preferredMimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
        .find(mimeType => MediaRecorder.isTypeSupported(mimeType))
      const createdRecorder = preferredMimeType
        ? new MediaRecorder(acquiredStream, { mimeType: preferredMimeType })
        : new MediaRecorder(acquiredStream)
      recorder = createdRecorder
      recorderRef.current = createdRecorder
      createdRecorder.ondataavailable = event => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data)
      }
      createdRecorder.onerror = () => {
        if (voiceSessionRef.current !== sessionId) return
        voiceSessionRef.current += 1
        acquiredStream.getTracks().forEach(track => track.stop())
        if (streamRef.current === acquiredStream) streamRef.current = null
        if (recorderRef.current === createdRecorder) recorderRef.current = null
        setVoiceError('Recording failed. Check microphone permissions and try again.')
        setVoiceState('review')
      }
      createdRecorder.onstop = () => {
        acquiredStream.getTracks().forEach(track => track.stop())
        if (streamRef.current === acquiredStream) streamRef.current = null
        if (recorderRef.current === createdRecorder) recorderRef.current = null
        if (voiceSessionRef.current !== sessionId) return
        const blob = new Blob(audioChunksRef.current, { type: createdRecorder.mimeType || 'audio/webm' })
        void transcribeAudio(blob, sessionId)
      }
      createdRecorder.start()
      setVoiceState('recording')
    } catch (startError) {
      stream?.getTracks().forEach(track => track.stop())
      if (streamRef.current === stream) streamRef.current = null
      if (recorderRef.current === recorder) recorderRef.current = null
      if (voiceSessionRef.current !== sessionId) return
      const name = startError instanceof Error ? startError.name : ''
      setVoiceError(name === 'NotAllowedError' || name === 'PermissionDeniedError'
        ? 'Microphone access was denied. Allow microphone access for this site in your browser and Windows settings.'
        : startError instanceof Error ? startError.message : 'Could not start microphone recording.')
      setVoiceState('review')
    }
  }

  const stopRecording = () => {
    const recorder = recorderRef.current
    if (recorder?.state === 'recording') recorder.stop()
  }

  const closeVoice = () => {
    voiceSessionRef.current += 1
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    streamRef.current?.getTracks().forEach(track => track.stop())
    recorderRef.current = null
    streamRef.current = null
    audioChunksRef.current = []
    stopSpeaking()
    setVoiceOpen(false)
    setVoiceTranscript('')
    setVoiceResponse('')
    setVoiceError('')
    setVoiceActionIndex(null)
  }

  const submitTranscript = () => {
    if (!voiceTranscript.trim()) {
      setVoiceError('Review the transcription and enter a message before sending.')
      return
    }
    setVoiceError('')
    void send(voiceTranscript, voiceSessionRef.current)
  }

  const renderActionPreview = (message: ChatMessage, messageIndex: number) => {
    const action = message.action
    if (!action) return null
    const labels: Record<string, string> = {
      title: 'Title',
      category: 'Category',
      facility: 'Facility',
      description: 'Description',
      activity_date: 'Date',
      start_time: 'Start time',
      end_time: 'End time',
      participants: 'Participants',
      challenges: 'Challenges',
      additional_notes: 'Additional notes',
      status: 'Status',
    }
    const formatValue = (field: string, value: unknown) => {
      if (value === null || value === undefined || value === '') return 'Not provided'
      if (field === 'activity_date' && typeof value === 'string') return formatDate(value)
      return String(value)
    }
    const details = action.type === 'create'
      ? Object.entries(action.activity)
      : action.type === 'update'
        ? Object.entries(action.changes)
        : [
          ['title', action.current.title],
          ['category', action.current.category],
          ['activity_date', action.current.activity_date],
          ['status', action.current.status],
        ]
    const heading = action.type === 'create'
      ? 'New activity preview'
      : action.type === 'update'
        ? `Edit preview · ${action.current.title}`
        : `Delete preview · ${action.current.title}`
    const confirmationLabel = action.type === 'create'
      ? 'Confirm & save'
      : action.type === 'update'
        ? 'Confirm edit'
        : 'Confirm delete'

    return <section className="activity-action-preview" aria-label={heading}>
      <strong>{heading}</strong>
      {action.type === 'update' && <p>Current record from {formatDate(action.current.activity_date)}. The listed fields will change.</p>}
      {action.type === 'delete' && <p>This will permanently remove this activity from your records.</p>}
      <dl>{details.map(([field, value]) => <div key={field}><dt>{labels[field] ?? field}</dt><dd>{formatValue(field, value)}</dd></div>)}</dl>
      {message.actionStatus === 'confirmed'
        ? <p className="action-status">Confirmed and applied.</p>
        : message.actionStatus === 'cancelled'
          ? <p className="action-status">Cancelled. No changes were made.</p>
          : <div className="activity-action-buttons">
            <button className={action.type === 'delete' ? 'danger-button' : 'primary'} onClick={() => void confirmActivityAction(messageIndex)} disabled={sending}>
              {sending ? 'Applying…' : confirmationLabel}
            </button>
            <button className="secondary" onClick={() => cancelActivityAction(messageIndex)} disabled={sending}>Cancel</button>
          </div>}
    </section>
  }

  const suggestions = ['Help me document a workshop', 'What details should I record for an official visit?', 'Help me outline a monthly report']
  const orbState = voiceError
    ? 'error'
    : voiceState === 'recording'
      ? 'listening'
      : voiceState === 'transcribing' || voiceState === 'sending'
        ? 'thinking'
        : voiceState === 'response'
          ? speaking ? 'speaking' : 'ready'
          : 'idle'
  const voiceStatus = voiceState === 'requesting' ? 'Requesting microphone permission…'
    : voiceState === 'recording' ? 'Listening. Speak naturally, then stop when finished.'
      : voiceState === 'transcribing' ? 'Transcribing with Groq Whisper…'
        : voiceState === 'sending' ? 'Sending your reviewed message to Qwen…'
          : voiceState === 'response' ? speaking ? 'Speaking your reply…' : 'Response ready'
            : 'Review your message'
  return <div className="assistant-layout">
    <section className="assistant-card">
      <div className="assistant-heading">
        <div className="ai-avatar"><Bot size={22}/></div>
        <div className="assistant-title"><h1>{settings?.assistant_name ?? activeOrganisation?.name ?? 'Organisation Assistant'}</h1><p>Daily conversations are saved · choose a date to revisit them</p></div>
        <label className="conversation-date-label">Conversation date<input type="date" value={conversationDate} onChange={event => changeConversationDate(event.target.value)} disabled={sending || historyLoading}/></label>
        <label className="model-select-label">AI model<select value={target} onChange={event => { if (isAiTarget(event.target.value)) setTarget(event.target.value) }} disabled={sending}><option value="auto">Automatic (free fallbacks)</option><option value="gemini-4-hydrogen">Gemini 4 Hydrogen</option><option value="gemini-3.5-flash-lite">Gemini 3.5 Flash-Lite</option><option value="qwen-openrouter">Qwen3 14B (OpenRouter)</option><option value="openrouter-free">OpenRouter free models</option></select></label>
      </div>
      <div className="chat-area" aria-live="polite">
        {historyLoading && <div className="typing-state"><LoaderCircle className="spin" size={15}/>Loading this day’s conversation…</div>}
        {!historyLoading && messages.length === 0 && <div className="message assistant"><div className="message-avatar"><Bot size={15}/></div><div>Hello! Tell me what happened today, and I’ll help you document it. This conversation is saved to your account under the selected date.</div></div>}
        {messages.map((message, index) => <div key={index} className={`message ${message.role}`}><div className="message-avatar">{message.role === 'assistant' ? <Bot size={15}/> : <UserRound size={15}/>}</div><div>{message.text}{message.provider && message.model && <small className="message-model">{message.provider} · {message.model}</small>}{renderActionPreview(message, index)}</div></div>)}
        {sending && <div className="message assistant"><div className="message-avatar"><Bot size={15}/></div><div className="typing-state"><LoaderCircle className="spin" size={15}/>AI is thinking…</div></div>}
      </div>
      {error && <div className="chat-error" role="alert">{error}</div>}
      <div className="composer"><textarea value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send() } }} placeholder="Tell me what happened…"/><button className="mic" onClick={() => void startVoice()} title="Start voice assistant" disabled={sending || historyLoading}><Mic size={19}/></button><button className="send" onClick={() => void send()} disabled={sending || historyLoading || !input.trim()}>{sending ? 'Sending…' : 'Send'}</button></div>
    </section>
    <aside className="assistant-tips"><h3>Try asking</h3>{suggestions.map(suggestion=><button key={suggestion} onClick={()=>void send(suggestion)} disabled={sending || historyLoading}>{suggestion}</button>)}</aside>
    {voiceOpen && <div className="voice-backdrop" role="presentation">
      <section className="voice-dialog" role="dialog" aria-modal="true" aria-labelledby="voice-title">
        <div className="voice-dialog-heading"><div><p className="eyebrow">VOICE ASSISTANT</p><h2 id="voice-title">Talk to your organisation assistant</h2></div><button className="icon-button" onClick={closeVoice} aria-label="Close voice assistant"><X size={18}/></button></div>
        <div className={`voice-orb-stage ${orbState}`} aria-hidden="true">
          <div className="voice-orb-aura"/>
          <div className="voice-orb"><div className="voice-orb-dots"><span/><span/><span/></div></div>
        </div>
        <p className={`voice-status ${voiceState}`} role="status" aria-live="polite">{voiceStatus}</p>
        {voiceState === 'recording' && <button className="primary full voice-main-action" onClick={stopRecording}><Square size={16}/>Stop & transcribe</button>}
        {voiceState === 'transcribing' && <div className="voice-progress"><LoaderCircle className="spin" size={20}/>Your audio is being processed securely by Groq.</div>}
        {voiceTranscript && <label className="voice-transcript-label">Review and correct the transcription
          <textarea value={voiceTranscript} onChange={event => setVoiceTranscript(event.target.value)} disabled={voiceState === 'sending'} />
        </label>}
        {voiceState === 'review' && <div className="voice-actions">
          {voiceTranscript
            ? <button className="primary" onClick={submitTranscript} disabled={sending || !voiceTranscript.trim()}>Send to assistant</button>
            : <button className="primary" onClick={() => void startVoice()} disabled={sending}><Mic size={16}/>Try microphone again</button>}
        </div>}
        {voiceState === 'sending' && <div className="voice-progress"><LoaderCircle className="spin" size={20}/>Checking your organisation activity records and preparing a reply.</div>}
        {voiceState === 'response' && <>
          <div className="voice-response"><strong>Assistant</strong><p>{voiceResponse}</p></div>
          {voiceActionIndex !== null && messages[voiceActionIndex] && renderActionPreview(messages[voiceActionIndex], voiceActionIndex)}
          <div className="voice-actions">
            {speaking && <button className="secondary" onClick={stopSpeaking}><VolumeX size={16}/>Interrupt speech</button>}
            {!speaking && <button className="secondary" onClick={() => speakText(voiceResponse)}><Volume2 size={16}/>Read aloud</button>}
            <button className="primary" onClick={() => void startVoice()} disabled={sending}><Mic size={16}/>Ask another question</button>
          </div>
        </>}
        {voiceError && <p className="form-error voice-error" role="alert">{voiceError}</p>}
        <div className="voice-dialog-footer"><span>Audio is sent to Groq for transcription; only the corrected text is sent to Qwen.</span><button className="text-button" onClick={closeVoice}>Close</button></div>
      </section>
    </div>}
  </div>
}

export default Assistant
