import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { waitUntil } from '@vercel/functions'
import { changeRound, readRound } from '../server/round-store.js'
import { notifyScore, validPushEndpoint } from '../server/notify.js'

/** @typedef {import('../server/round-store.js').State} State */
/** @typedef {import('../src/model').Mood} Mood */

const cookie = '__Host-ghosted-round'
const maxAge = 60 * 60 * 24 * 90
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const codeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const codePattern = new RegExp(`^[${codeAlphabet}]{24}$`)
const deviceCodePattern = new RegExp(`^[${codeAlphabet}]{16}$`)
const deviceCodeLifetime = 10 * 60_000
const knownMoods = new Set(['great', 'good', 'okay', 'low', 'rough'])

class RequestIssue extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

/** @param {string} value */
function sign(value) {
  return createHmac('sha256', process.env.GHOSTED_ROUND_KEY ?? '').update(value).digest('base64url')
}

/** @param {string} value @param {number} age */
function sessionCookie(value, age) {
  return `${cookie}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`
}

/** @param {string} id */
function startSession(id) {
  const value = id + '.' + (Math.floor(Date.now() / 1000) + maxAge)
  return sessionCookie(value + '.' + sign('session:' + value), maxAge)
}

/** @param {Request} request */
function currentUser(request) {
  const token = request.headers.get('cookie')?.split('; ').find(item => item.startsWith(cookie + '='))?.slice(cookie.length + 1)
  if (!token || token.length > 150) return null
  const [id, expiry, signature] = token.split('.')
  if (!id || !uuid.test(id) || !expiry || !/^\d+$/.test(expiry) || Number(expiry) <= Date.now() / 1000 || !signature) return null
  const expected = sign('session:' + id + '.' + expiry)
  if (signature.length !== expected.length) return null
  const givenBytes = Buffer.from(signature)
  const expectedBytes = Buffer.from(expected)
  return givenBytes.length === expectedBytes.length && timingSafeEqual(givenBytes, expectedBytes) ? id : null
}

/** @param {State} state @param {string} user */
function boardFor(state, user) {
  const privateAccount = state.accounts[user]
  if (!privateAccount) throw new RequestIssue('Melde dich bitte erneut an.', 401)

  const events = state.events.filter(event => event.actor_id === user || event.target_id === user)
  const friends = state.pairs.filter(pair => pair.left === user || pair.right === user).map(pair => {
    const other = pair.left === user ? pair.right : pair.left
    let outgoing = 0
    let incoming = 0
    for (const event of events) {
      if (event.friendship_id !== pair.id) continue
      if (event.actor_id === user) outgoing += event.delta
      else incoming += event.delta
    }
    return { id: pair.id, profile: state.accounts[other].profile, incoming, outgoing, status: state.statuses[other] ?? null }
  })
  return {
    profile: privateAccount.profile, friends,
    events: events.slice(0, 100).map(({ nonce, ...event }) => event),
    journal: state.journal.filter(entry => entry.user === user).slice(0, 50).map(({ user, nonce, ...entry }) => entry),
    status: state.statuses[user] ?? null,
  }
}

/** @param {unknown} data @param {string} [message] */
function validId(data, message = 'Diese Freundschaft ist nicht verfügbar.') {
  if (typeof data !== 'string' || !uuid.test(data)) throw new RequestIssue(message)
  return data
}

/** @param {unknown} value @param {number} max @param {boolean} optional */
function validText(value, max, optional) {
  if (typeof value !== 'string') throw new RequestIssue('Prüfe deine Eingabe.')
  const trimmed = value.trim()
  if ((!trimmed && !optional) || trimmed.length > max) throw new RequestIssue('Prüfe die Länge deiner Eingabe.')
  return trimmed
}

/** @param {unknown} data @param {number} [status] @param {string} [setCookie] */
function json(data, status = 200, setCookie) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' })
  if (setCookie) headers.set('Set-Cookie', setCookie)
  return Response.json(data, { status, headers })
}

/** @param {Record<string, unknown>} input @param {string | null} user */
async function action(input, user) {
  if (input.op === 'session') {
    if (!user) return json({ id: null })
    const { state } = await readRound()
    return state.accounts[user] ? json({ id: user }) : json({ id: null }, 200, sessionCookie('', 0))
  }
  if (input.op === 'logout') return json({ id: null }, 200, sessionCookie('', 0))
  if (input.op === 'login' && typeof input.code === 'string' && deviceCodePattern.test(input.code)) {
    const key = createHash('sha256').update('ghosted-device:' + input.code).digest('hex')
    const id = await changeRound(state => {
      const match = Object.entries(state.deviceCodes ?? {}).find(([, device]) =>
        device.key === key && device.expiresAt > Date.now(),
      )
      if (!match || !state.accounts[match[0]]) {
        throw new RequestIssue('Dieser Gerätecode ist abgelaufen oder wurde schon verwendet.', 401)
      }
      delete state.deviceCodes?.[match[0]]
      return match[0]
    })
    return json({ id }, 200, startSession(id))
  }
  if (input.op === 'register' || input.op === 'login') {
    if (typeof input.code !== 'string' || !codePattern.test(input.code)) throw new RequestIssue('Prüfe deinen Zugangscode.')
    const key = createHash('sha256').update('ghosted-account:' + input.code).digest('hex')
    if (input.op === 'login') {
      const { state } = await readRound()
      const account = Object.values(state.accounts).find(entry => entry.key === key)
      if (!account) throw new RequestIssue('Dieser Zugangscode wurde nicht gefunden.', 401)
      return json({ id: account.profile.id }, 200, startSession(account.profile.id))
    }
    const name = validText(input.name, 24, false)
    const id = await changeRound(state => {
      const known = Object.values(state.accounts).find(account => account.key === key)
      if (known) return known.profile.id
      const newId = randomUUID()
      const avatar = parseInt(newId.slice(0, 2), 16) % 5
      state.accounts[newId] = { key, profile: { id: newId, name, avatar }, createdAt: new Date().toISOString() }
      return newId
    })
    return json({ id }, 200, startSession(id))
  }

  if (!user) throw new RequestIssue('Melde dich bitte an.', 401)
  const me = user
  if (input.op === 'board') {
    const { state } = await readRound()
    return json(boardFor(state, me))
  }

  const result = await changeRound(state => {
    if (!state.accounts[me]) throw new RequestIssue('Melde dich bitte erneut an.', 401)
    switch (input.op) {
      case 'device-code': {
        const code = Array.from({ length: 16 }, () => codeAlphabet[randomInt(codeAlphabet.length)]).join('')
        const key = createHash('sha256').update('ghosted-device:' + code).digest('hex')
        state.deviceCodes ??= {}
        state.deviceCodes[me] = { key, expiresAt: Date.now() + deviceCodeLifetime }
        return { data: code.match(/.{4}/g)?.join('-') }
      }
      case 'invite': {
        const now = Date.now()
        const active = Object.entries(state.invites).find(([, item]) => item.issuer === me && !item.redeemedBy && item.expiresAt > now)
        if (active) return { data: active[0] }
        const code = randomUUID()
        state.invites[code] = { issuer: me, expiresAt: now + 7 * 86400_000 }
        return { data: code }
      }
      case 'accept': {
        const code = validId(input.code, 'Dieser Einladungslink ist ungültig.')
        const invite = state.invites[code]
        if (!invite || (invite.redeemedBy ? invite.redeemedBy !== me : invite.expiresAt <= Date.now())) {
          throw new RequestIssue('Dieser Einladungslink ist abgelaufen oder wurde schon verwendet.')
        }
        if (invite.issuer === me) throw new RequestIssue('Das ist dein eigener Link. Schick ihn an jemanden.')
        const match = state.pairs.find(pair => pair.left === me && pair.right === invite.issuer || pair.right === me && pair.left === invite.issuer)
        invite.redeemedBy = me
        if (match) return { data: match.id }
        const id = randomUUID()
        state.pairs.push({ id, left: invite.issuer, right: me })
        return { data: id }
      }
      case 'score': {
        const id = validId(input.pairId)
        const nonce = validId(input.nonce, 'Speichere die Punkte erneut.')
        const points = input.points
        const reason = validText(input.reason, 100, false)
        if (typeof points !== 'number' || !Number.isInteger(points) || points === 0 || Math.abs(points) > 999) {
          throw new RequestIssue('Wähle zwischen 1 und 999 Punkten.')
        }
        const pair = state.pairs.find(item => item.id === id && (item.left === me || item.right === me))
        if (!pair) throw new RequestIssue('Diese Freundschaft ist nicht verfügbar.', 403)
        if (state.events.some(event => event.actor_id === me && event.nonce === nonce)) return { data: null }
        const recipient = pair.left === me ? pair.right : pair.left
        const eventId = randomUUID()
        state.events.unshift({
          id: eventId, friendship_id: pair.id, actor_id: me, target_id: recipient,
          delta: points, reason, nonce, created_at: new Date().toISOString(),
        })
        return { data: null, push: { recipient, eventId, points, devices: state.devices[recipient] ?? [] } }
      }
      case 'checkin': {
        const nonce = validId(input.nonce, 'Speichere deinen Check-in erneut.')
        const note = validText(input.note, 180, true)
        const mood = /** @type {Mood} */ (input.mood)
        if (!knownMoods.has(mood) || typeof input.shared !== 'boolean') throw new RequestIssue('Wähle eine Stimmung.')
        if (state.journal.some(entry => entry.user === me && entry.nonce === nonce)) return { data: null }
        const status = { mood, note, created_at: new Date().toISOString() }
        state.journal.unshift({ ...status, user: me, nonce, id: randomUUID(), shared: input.shared })
        if (input.shared) state.statuses[me] = status
        return { data: null }
      }
      case 'hide': {
        delete state.statuses[me]
        return { data: null }
      }
      case 'subscribe': {
        const subscription = /** @type {import('web-push').PushSubscription | null} */ (input.subscription)
        if (!subscription || typeof subscription.endpoint !== 'string' || subscription.endpoint.length > 2048
          || !validPushEndpoint(subscription.endpoint) || !/^[\w-]{80,128}$/.test(subscription.keys?.p256dh ?? '')
          || !/^[\w-]{16,64}$/.test(subscription.keys?.auth ?? '')) {
          throw new RequestIssue('Dieses Gerät konnte nicht für Push registriert werden.')
        }
        for (const id of Object.keys(state.devices)) {
          state.devices[id] = state.devices[id].filter(device => device.endpoint !== subscription.endpoint)
        }
        const existing = state.devices[me] ?? []
        state.devices[me] = [{ endpoint: subscription.endpoint, keys: subscription.keys }, ...existing].slice(0, 8)
        return { data: null }
      }
      case 'unsubscribe': {
        state.devices[me] = (state.devices[me] ?? []).filter(device => device.endpoint !== input.endpoint)
        return { data: null }
      }
      default:
        throw new RequestIssue('Unbekannte Aktion.', 404)
    }
  })

  if (result.push && result.push.devices.length) {
    const { eventId, points, devices, recipient } = result.push
    waitUntil((async () => {
      const deliveries = await Promise.all(devices.map(device => notifyScore(device, points, eventId)))
      const expired = devices.filter((_, index) => deliveries[index] === 'expired').map(device => device.endpoint)
      if (expired.length) {
        await changeRound(state => {
          state.devices[recipient] = (state.devices[recipient] ?? []).filter(device => !expired.includes(device.endpoint))
        })
      }
    })().catch(() => undefined))
  }
  return json({ data: result.data })
}

export default {
  /** @param {Request} request */
  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    if (!process.env.GHOSTED_ROUND_KEY || !process.env.BLOB_READ_WRITE_TOKEN) return json({ error: 'Ghosted wird eingerichtet.' }, 503)
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) return json({ error: 'Öffne die Ghosted-App.' }, 403)
    if (!request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'Unbekanntes Format.' }, 415)

    const raw = await request.text()
    if (raw.length > 5000) return json({ error: 'Eingabe zu lang.' }, 413)
    const input = await Promise.resolve().then(() => JSON.parse(raw)).catch(() => null)
    if (!input || typeof input.op !== 'string') return json({ error: 'Prüfe deine Eingabe.' }, 400)
    try {
      return await action(input, currentUser(request))
    } catch (issue) {
      if (issue instanceof RequestIssue) return json({ error: issue.message }, issue.status)
      console.error('Ghosted storage failed', issue instanceof Error ? issue.name : 'unknown')
      return json({ error: 'Ghosted konnte gerade nicht speichern oder laden. Versuch es erneut.' }, 503)
    }
  },
}
