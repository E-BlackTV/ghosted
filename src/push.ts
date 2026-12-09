import { db, hosted, hostedRequest, liveAvailable } from './backend'

const publicKey = import.meta.env.VITE_GHOSTED_VAPID_PUBLIC_KEY?.trim()
const savedAccount = 'ghosted-push-account'
export const pushConfigured = Boolean(publicKey)

export function pushSupported() {
  return 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator
}

export async function pushEnabled(userId: string) {
  if (!pushConfigured || !pushSupported() || Notification.permission !== 'granted'
    || localStorage.getItem(savedAccount) !== userId) return false
  const registration = await navigator.serviceWorker.getRegistration()
  return Boolean(await registration?.pushManager.getSubscription())
}

export async function enablePush(userId: string, registration: ServiceWorkerRegistration) {
  if (!publicKey || !liveAvailable || !pushSupported()) throw new Error('Öffne Ghosted als Homescreen-App und versuch es dort erneut.')
  if (Notification.permission === 'denied') throw new Error('Erlaube Benachrichtigungen in den Einstellungen deines Browsers oder Handys.')

  const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/')
  const applicationServerKey = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), char => char.charCodeAt(0))
  let subscription: PushSubscription
  let timeout = 0
  try {
    // Safari requires the permission request to originate directly from the button gesture.
    const attempt = registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    const deadline = new Promise<never>((_, reject) => {
      timeout = window.setTimeout(() => reject(new DOMException('Push-Abonnement dauert zu lange.', 'TimeoutError')), 30_000)
    })
    subscription = await Promise.race([attempt, deadline])
  } catch (issue) {
    if (Notification.permission !== 'granted' || issue instanceof DOMException && issue.name === 'NotAllowedError') {
      throw new Error('Erlaube Benachrichtigungen in den Einstellungen deines Browsers oder Handys.')
    }
    throw new Error('Dieses Gerät konnte sich gerade nicht für Web-Push anmelden.')
  } finally {
    window.clearTimeout(timeout)
  }
  try {
    if (hosted) await hostedRequest('subscribe', { subscription: subscription.toJSON() })
    else if ((await db!.rpc('ghost_push_subscribe', { details: subscription.toJSON() })).error) throw new Error()
  } catch {
    await subscription.unsubscribe()
    throw new Error('Die Benachrichtigung konnte nicht eingerichtet werden.')
  }
  localStorage.setItem(savedAccount, userId)
}

export async function disablePush() {
  if (!pushConfigured || !liveAvailable || !pushSupported()) return
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (subscription) {
    try {
      if (hosted) await hostedRequest('unsubscribe', { endpoint: subscription.endpoint })
      else if ((await db!.rpc('ghost_push_unsubscribe', { address: subscription.endpoint })).error) throw new Error()
      await subscription.unsubscribe()
    } catch {
      const removed = await subscription.unsubscribe()
      if (!removed) throw new Error('Die Benachrichtigung konnte nicht ausgeschaltet werden.')
    }
  }
  localStorage.removeItem(savedAccount)
}
