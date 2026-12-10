export type Mood = 'great' | 'good' | 'okay' | 'low' | 'rough'

export const moods: { value: Mood; face: string; label: string; color: string }[] = [
  { value: 'great', face: '✷', label: 'Mega', color: 'lime' },
  { value: 'good', face: '◡', label: 'Gut', color: 'lime' },
  { value: 'okay', face: '−', label: 'Geht so', color: 'peach' },
  { value: 'low', face: '⌣', label: 'Müde', color: 'lilac' },
  { value: 'rough', face: '~', label: 'Mies', color: 'rose' },
]

export type Profile = { id: string; name: string; avatar: number }
export type Status = { mood: Mood; note: string; created_at: string }
export type Friend = {
  id: string
  profile: Profile
  outgoing: number
  incoming: number
  status: Status | null
}
export type ScoreEvent = {
  id: string
  friendship_id: string
  actor_id: string
  target_id: string
  delta: number
  reason: string
  created_at: string
}
export type CheckIn = Status & { id: string; shared: boolean }
export type Board = {
  profile: Profile
  friends: Friend[]
  events: ScoreEvent[]
  journal: CheckIn[]
  status: Status | null
}

const numberFormat = new Intl.NumberFormat('de-AT')
export const number = (value: number) => numberFormat.format(value)
export const signed = (value: number) => value < 0 ? '−' + number(-value) : '+' + number(value)

export function relativeTime(value: string) {
  const date = new Date(value)
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60_000))
  if (minutes < 1) return 'Gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  if (minutes < 1440) return `vor ${Math.floor(minutes / 60)} Std.`
  return new Intl.DateTimeFormat('de-AT', { day: 'numeric', month: 'short' }).format(date)
}

export function silenceMinutes(value: number) {
  if (value === 0) return 'Alles ausgeglichen'
  if (value < 0) return `${number(-value)} Min. Nettigkeitsguthaben`
  const hours = Math.floor(value / 60)
  const minutes = value % 60
  const duration = [hours ? `${number(hours)} Std.` : '', minutes ? `${minutes} Min.` : ''].filter(Boolean).join(' ')
  return `${duration} Funkstille`
}

export function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
