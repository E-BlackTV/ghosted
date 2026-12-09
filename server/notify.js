import { sendNotification, WebPushError } from 'web-push'

/** @param {string} endpoint */
export function validPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return false
    return ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(url.hostname)
      || url.hostname.endsWith('.push.apple.com')
  } catch {
    return false
  }
}

/** @param {import('web-push').PushSubscription} subscription @param {number} delta @param {string} tag */
export async function notifyScore(subscription, delta, tag) {
  const publicKey = process.env.VITE_GHOSTED_VAPID_PUBLIC_KEY
  const privateKey = process.env.GHOSTED_VAPID_PRIVATE_KEY
  const subject = process.env.GHOSTED_VAPID_SUBJECT
  if (!publicKey || !privateKey || !subject || !validPushEndpoint(subscription.endpoint)) return 'skipped'

  const points = (delta < 0 ? '−' : '+') + Math.abs(delta)
  try {
    await sendNotification(subscription, JSON.stringify({
      title: 'Ghosted',
      body: `${points} G für dich. Schau in deinen Verlauf.`,
      tag,
    }), { vapidDetails: { subject, publicKey, privateKey }, TTL: 1800, timeout: 5000 })
    return 'sent'
  } catch (issue) {
    if (issue instanceof WebPushError && (issue.statusCode === 404 || issue.statusCode === 410)) return 'expired'
    console.warn('Ghosted push request failed', issue instanceof WebPushError ? issue.statusCode : 'transport')
    return 'failed'
  }
}
