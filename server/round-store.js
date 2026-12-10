import { BlobPreconditionFailedError, get, put } from '@vercel/blob'

/** @typedef {import('../src/model').Profile} Profile */
/** @typedef {import('../src/model').ScoreEvent} ScoreEvent */
/** @typedef {import('../src/model').CheckIn} CheckIn */
/** @typedef {import('../src/model').Status} Status */
/** @typedef {import('web-push').PushSubscription} PushSubscription */
/** @typedef {{ profile: Profile, key: string, createdAt: string }} Account */
/** @typedef {{ id: string, left: string, right: string }} Pair */
/** @typedef {{ issuer: string, redeemedBy?: string, expiresAt: number }} Invite */
/** @typedef {{ accounts: Record<string, Account>, pairs: Pair[], invites: Record<string, Invite>,
 * events: (ScoreEvent & { nonce: string })[], journal: (CheckIn & { user: string, nonce: string })[],
 * statuses: Record<string, Status>, devices: Record<string, PushSubscription[]>,
 * deviceCodes?: Record<string, { key: string, expiresAt: number }> }} State */

const pathname = 'ghosted-v1.json'

export async function readRound() {
  const blob = await get(pathname, { access: 'private', useCache: false })
  /** @type {State} */
  const empty = { accounts: {}, pairs: [], invites: {}, events: [], journal: [], statuses: {}, devices: {} }
  if (!blob?.stream) return { state: empty, etag: null }
  const state = /** @type {State} */ (await new Response(blob.stream).json())
  // Compressed downloads mark the same stored object tag as weak. Blob writes require its strong form.
  const etag = blob.blob.etag.replace(/^W\//, '')
  return { state, etag }
}

/** @template T @param {(state: State) => T} apply */
export async function changeRound(apply) {
  for (let tryNumber = 0; tryNumber < 6; tryNumber++) {
    const { state, etag } = await readRound()
    const previous = JSON.stringify(state)
    const result = apply(state)
    const next = JSON.stringify(state)
    if (previous === next) return result
    try {
      await put(pathname, next, {
        access: 'private',
        contentType: 'application/json',
        allowOverwrite: etag !== null,
        ...(etag ? { ifMatch: etag } : {}),
      })
      return result
    } catch (issue) {
      const firstWriteRace = !etag && issue instanceof Error && /already exists/i.test(issue.message)
      if (!(issue instanceof BlobPreconditionFailedError) && !firstWriteRace) throw issue
      await new Promise(resolve => setTimeout(resolve, (tryNumber + 1) * 25 + Math.random() * 40))
    }
  }
  throw new Error('Das Board wird gerade aktualisiert. Versuch es noch einmal.')
}
