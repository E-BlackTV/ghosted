import { createClient } from '@supabase/supabase-js'
import { waitUntil } from '@vercel/functions'
import { notifyScore } from '../server/notify.js'

/** @typedef {{ endpoint: string; subscription: import('web-push').PushSubscription; delta: number }} Receiver */

const idPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

/**
 * @param {import('@supabase/supabase-js').SupabaseClient} admin
 * @param {string} eventId
 */
async function sendPush(admin, eventId) {
  const { data, error } = await admin.rpc('ghost_claim_push', { points_event: eventId })
  if (error || !data) return
  await Promise.allSettled(/** @type {Receiver[]} */ (data).map(async entry => {
    if (entry.subscription.endpoint !== entry.endpoint) return
    if (await notifyScore(entry.subscription, entry.delta, eventId) === 'expired') {
      await admin.from('push_subscriptions').delete().eq('endpoint', entry.endpoint)
    }
  }))
}

export default {
  /** @param {Request} request */
  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const auth = request.headers.get('authorization')
    if (!auth?.startsWith('Bearer ')) return new Response(null, { status: 401 })

    const url = process.env.VITE_SUPABASE_URL
    const publicKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
    if (!url || !publicKey) return new Response(null, { status: 503 })

    const body = await request.json().catch(() => null)
    if (!body || typeof body.pair_id !== 'string' || typeof body.request_id !== 'string'
      || !idPattern.test(body.pair_id) || !idPattern.test(body.request_id)
      || !Number.isInteger(body.points) || typeof body.message !== 'string' || body.message.length > 200) {
      return Response.json({ error: 'Prüfe Punkte und Grund.' }, { status: 400 })
    }

    const client = createClient(url, publicKey, {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await client.rpc('ghost_score', {
      pair_id: body.pair_id, points: body.points, message: body.message, request_id: body.request_id,
    })
    if (error) {
      return Response.json({
        error: error.code === 'P0001' ? error.message : 'Punkte konnten nicht gespeichert werden. Versuch es erneut.',
      }, { status: 400 })
    }

    const secret = process.env.SUPABASE_SECRET_KEY
    if (secret && typeof data === 'string') {
      const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })
      waitUntil(sendPush(admin, data))
    }
    return new Response(null, { status: 204 })
  },
}
