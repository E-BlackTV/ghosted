import { createClient } from '@supabase/supabase-js'
import type { Board, Mood } from './model'

const projectUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export const db = projectUrl && publishableKey
  ? createClient(projectUrl, publishableKey, { auth: { detectSessionInUrl: false } })
  : null

export const hosted = !db && import.meta.env.VITE_GHOSTED_HOSTED === 'true'
export const liveAvailable = Boolean(db || hosted)
export type GhostSession = { user: { id: string } }

const sessionEvent = 'ghosted-hosted-session'
const sessionStorageKey = 'ghosted-session-version'

export async function hostedRequest<T>(op: string, payload: Record<string, unknown> = {}) {
  const response = await fetch('/api/round', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, ...payload }),
    cache: 'no-store',
  }).catch(() => null)
  if (op === 'board' && response?.status === 401) announceHostedSession(null)
  const data = await response?.json().catch(() => null)
  if (!response?.ok || !data) throw new Error(data?.error ?? 'Ghosted ist gerade nicht erreichbar.')
  return data as T
}

function announceHostedSession(id: string | null) {
  window.dispatchEvent(new CustomEvent(sessionEvent, { detail: id }))
  try {
    localStorage.setItem(sessionStorageKey, String(Date.now()))
  } catch {
    // The cookie still works when browser storage is disabled.
  }
}

export function observeSession(
  onSession: (session: GhostSession | null) => void,
  onError: (message: string) => void,
) {
  if (db) {
    const { data } = db.auth.onAuthStateChange((_event, session) => onSession(session))
    return () => data.subscription.unsubscribe()
  }
  if (!hosted) return () => undefined

  let connected = true
  let sequence = 0
  const toSession = (id: string | null) => onSession(id ? { user: { id } } : null)
  function apply(event: Event) {
    sequence++
    toSession((event as CustomEvent<string | null>).detail)
  }
  function refresh() {
    const current = ++sequence
    void hostedRequest<{ id: string | null }>('session').then(
      result => { if (connected && current === sequence) toSession(result.id) },
      () => { if (connected && current === sequence) onError('Deine Anmeldung konnte gerade nicht geprüft werden.') },
    )
  }
  const storageChanged = (event: StorageEvent) => { if (event.key === sessionStorageKey) refresh() }
  window.addEventListener(sessionEvent, apply)
  window.addEventListener('storage', storageChanged)
  window.addEventListener('online', refresh)
  refresh()
  return () => {
    connected = false
    window.removeEventListener(sessionEvent, apply)
    window.removeEventListener('storage', storageChanged)
    window.removeEventListener('online', refresh)
  }
}

export async function signOut() {
  if (hosted) {
    await hostedRequest('logout')
    announceHostedSession(null)
  } else {
    const { error } = await client().auth.signOut({ scope: 'local' })
    if (error) throw new Error('Abmelden ging gerade nicht. Versuch es erneut.')
  }
}

function client() {
  if (!db) throw new Error('Die Live-Verbindung ist noch nicht eingerichtet.')
  return db
}

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export function normalizeCode(code: string) {
  return code.trim().toUpperCase().replace(/[\s-]/g, '')
}

function newCode() {
  const limit = 256 - (256 % alphabet.length)
  let code = ''
  while (code.length < 24) {
    for (const byte of crypto.getRandomValues(new Uint8Array(24))) {
      if (code.length === 24) break
      if (byte < limit) code += alphabet[byte % alphabet.length]
    }
  }
  return code.match(/.{4}/g)!.join('-')
}

async function credentials(value: string) {
  const code = normalizeCode(value)
  if (code.length !== 24 || [...code].some(letter => !alphabet.includes(letter))) {
    throw new Error('Prüfe deinen Zugangscode. Er besteht aus sechs Vierergruppen.')
  }
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('ghosted-account:' + code))
  const accountId = Array.from(new Uint8Array(bytes).slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('')
  return { email: `${accountId}@account.ghosted.example.com`, password: code }
}

export async function register(name: string) {
  const code = newCode()
  if (hosted) {
    const session = await hostedRequest<{ id: string }>('register', { name, code: normalizeCode(code) })
    announceHostedSession(session.id)
    return code
  }
  const { data, error } = await client().auth.signUp({
    ...await credentials(code),
    options: { data: { display_name: name } },
  })
  if (error || !data.session) throw new Error('Profil konnte nicht erstellt werden. Versuch es gleich noch einmal.')
  return code
}

export async function login(code: string) {
  if (hosted) {
    const session = await hostedRequest<{ id: string }>('login', { code: normalizeCode(code) })
    announceHostedSession(session.id)
    return
  }
  const { error } = await client().auth.signInWithPassword(await credentials(code))
  if (error) {
    if (error.status === 429) throw new Error('Zu viele Versuche. Warte kurz und probiere es erneut.')
    if (error.code === 'invalid_credentials') throw new Error('Dieser Zugangscode wurde nicht gefunden.')
    throw new Error('Anmeldung gerade nicht möglich. Prüfe deine Verbindung und versuch es erneut.')
  }
}

export async function createDeviceCode() {
  const { data } = await hostedRequest<{ data: string }>('device-code')
  return data
}

export async function loadBoard() {
  if (hosted) return hostedRequest<Board>('board')
  const { data, error } = await client().rpc('ghost_board')
  if (error || !data?.profile) throw new Error('Dein Board konnte nicht geladen werden.')
  return data as Board
}

export async function createInvite() {
  let code: string
  if (hosted) {
    code = (await hostedRequest<{ data: string }>('invite')).data
  } else {
    const { data, error } = await client().rpc('ghost_invite')
    if (error || !data) throw new Error('Der Einladungslink konnte nicht erstellt werden.')
    code = data
  }
  const url = new URL('/', window.location.origin)
  url.hash = 'einladung=' + code
  return url.href
}

export function pendingInvite() {
  const code = new URLSearchParams(location.hash.slice(1)).get('einladung')
  if (!code) return ''
  return /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(code) ? code.toLowerCase() : ''
}

export async function acceptInvite(code: string) {
  if (hosted) return (await hostedRequest<{ data: string }>('accept', { code })).data
  const { data, error } = await client().rpc('ghost_accept', { invite_code: code })
  if (error) {
    if (error.code === 'P0001') throw new Error(error.message)
    throw new Error('Die Einladung konnte nicht geöffnet werden. Versuch es erneut.')
  }
  return data as string
}

export async function sendScore(pairId: string, delta: number, reason: string, requestId: string) {
  if (hosted) {
    await hostedRequest('score', { pairId, points: delta, reason, nonce: requestId })
    return
  }
  const payload = { pair_id: pairId, points: delta, message: reason, request_id: requestId }
  const connection = client()
  if (import.meta.env.PROD && import.meta.env.VITE_GHOSTED_VAPID_PUBLIC_KEY) {
    const { data: { session } } = await connection.auth.getSession()
    if (!session) throw new Error('Melde dich erneut an, um Punkte zu vergeben.')
    const response = await fetch('/api/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify(payload),
    }).catch(() => null)
    if (response?.ok) return
    if (response?.status === 400) {
      const issue = await response.json().catch(() => null)
      throw new Error(issue?.error ?? 'Punkte konnten nicht gespeichert werden. Versuch es erneut.')
    }
    // A repeat uses the same request ID even if the server saved it before the connection dropped.
  }
  const { error } = await connection.rpc('ghost_score', payload)
  if (error) throw new Error(error.code === 'P0001' ? error.message : 'Punkte konnten nicht gespeichert werden. Versuch es erneut.')
}

export async function saveCheckIn(mood: Mood, note: string, shared: boolean, requestId: string) {
  if (hosted) {
    await hostedRequest('checkin', { mood, note, shared, nonce: requestId })
    return
  }
  const { error } = await client().rpc('ghost_checkin', {
    feeling: mood, message: note, share: shared, request_id: requestId,
  })
  if (error) throw new Error('Check-in konnte nicht gespeichert werden. Versuch es erneut.')
}

export async function hideStatus() {
  if (hosted) {
    await hostedRequest('hide')
    return
  }
  const { error } = await client().rpc('ghost_hide_status')
  if (error) throw new Error('Der geteilte Status konnte nicht entfernt werden.')
}
