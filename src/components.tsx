import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowDownLeft, ArrowUpRight, Clock3, Ghost, X } from 'lucide-react'
import { moods, number, relativeTime, signed, silenceMinutes, type Board, type Friend, type Mood, type Profile, type ScoreEvent } from './model'

export function Avatar({ profile, size = 'medium' }: { profile: Profile; size?: 'small' | 'medium' | 'large' }) {
  const initial = Array.from(profile.name.trim())[0]?.toLocaleUpperCase('de-AT') || 'G'
  return <span aria-hidden="true" className={`avatar avatar-${size} avatar-${profile.avatar}`}>{initial}</span>
}

export function MoodFace({ mood, small = false }: { mood: Mood; small?: boolean }) {
  const feeling = moods.find(option => option.value === mood)!
  return <span aria-hidden="true" className={`face face-${mood} face-${feeling.color}${small ? ' face-small' : ''}`}>
    <span className="face-eyes" /><span className="face-mouth">{feeling.face}</span>
  </span>
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return <div className="empty-state">
    <span className="section-icon">{icon}</span>
    <h2>{title}</h2>
    {children}
  </div>
}

export function Sheet({ title, children, onClose, dismissible = true }: {
  title: string
  children: ReactNode
  onClose: () => void
  dismissible?: boolean
}) {
  const element = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = element.current!
    dialog.showModal()
    document.body.classList.add('sheet-open')
    return () => {
      dialog.close()
      document.body.classList.remove('sheet-open')
    }
  }, [])

  return <dialog
    className="sheet"
    ref={element}
    aria-labelledby="sheet-title"
    onCancel={event => {
      event.preventDefault()
      if (dismissible) onClose()
    }}
    onClick={event => {
      if (!dismissible || event.target !== event.currentTarget) return
      const { top, right, bottom, left } = event.currentTarget.getBoundingClientRect()
      if (event.clientY < top || event.clientY > bottom || event.clientX < left || event.clientX > right) onClose()
    }}
  >
    <div className="sheet-handle" />
    <div className="sheet-top">
      <h2 id="sheet-title">{title}</h2>
      {dismissible && <button className="icon-button close-button" aria-label="Schließen" onClick={onClose}><X size={20} /></button>}
    </div>
    {children}
  </dialog>
}

export function SignalArt() {
  return <div className="signal-art" aria-hidden="true">
    <i /><i /><i /><i />
    <img src="/ghost.webp" alt="" width="210" height="210" />
  </div>
}

export function ScoreCard({ friend, direction, onDirection, onExplain }: {
  friend: Friend
  direction: 'outgoing' | 'incoming'
  onDirection: (value: 'outgoing' | 'incoming') => void
  onExplain: () => void
}) {
  const points = friend[direction]
  const width = number(Math.abs(points)).length + (points < 0 ? 1 : 0)
  const size = width > 7 ? ' long-score' : width > 4 ? ' medium-score' : ''
  return <section className="score-card" data-direction={direction} aria-label="Ghosting-Stand">
    <SignalArt />
    <div key={direction + ':' + points} className="score-wave" aria-hidden="true" />
    <div className="score-content">
      <div className="score-switch" role="group" aria-label="Richtung">
        <button type="button" aria-pressed={direction === 'outgoing'} onClick={() => onDirection('outgoing')}><ArrowUpRight size={14} /> Von dir</button>
        <button type="button" aria-pressed={direction === 'incoming'} onClick={() => onDirection('incoming')}><ArrowDownLeft size={14} /> An dich</button>
      </div>
      <p className="score-label">GHOSTING-PUNKTE</p>
      <p className={'score-value' + size} aria-live="polite" data-testid="score-value">
        <span key={points}>{points < 0 ? '−' + number(-points) : number(points)}</span>
        <span className="score-unit">G</span>
      </p>
      <button className="score-time" onClick={onExplain}><Clock3 size={14} />{silenceMinutes(points)}</button>
    </div>
  </section>
}

export function EventList({ events, board }: { events: ScoreEvent[]; board: Board }) {
  return <ul className="event-list">
    {events.map(event => {
      const outgoing = event.actor_id === board.profile.id
      const friend = board.friends.find(item => item.id === event.friendship_id)?.profile.name ?? 'Freund'
      return <li className="event-row" key={event.id}>
        <span className={`event-icon ${event.delta > 0 ? 'event-icon-plus' : 'event-icon-minus'}`} aria-hidden="true">
          {event.delta > 0 ? <Ghost size={19} strokeWidth={2} /> : <ArrowDownLeft size={21} strokeWidth={2} />}
        </span>
        <div className="event-text">
          <p>{event.reason}</p>
          <small>{outgoing ? `Du → ${friend}` : `${friend} → Du`} <span>·</span> <time dateTime={event.created_at}>{relativeTime(event.created_at)}</time></small>
        </div>
        <span className={`event-points ${event.delta < 0 ? 'event-points-minus' : ''}`}>{signed(event.delta)}<small> G</small></span>
      </li>
    })}
  </ul>
}

export async function copyText(value: string) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(value)
    return
  }
  throw new Error('Markiere den Text und kopiere ihn manuell.')
}
