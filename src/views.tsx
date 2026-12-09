import { useRef, useState, type FormEvent } from 'react'
import { Activity, ArrowDownLeft, ArrowLeft, ArrowRight, BookHeart, ChevronRight, Ghost, Heart, LockKeyhole, Plus, SmilePlus, UserRoundPlus, UsersRound } from 'lucide-react'
import { Avatar, EmptyState, EventList, MoodFace, ScoreCard } from './components'
import { moods, number, randomId, relativeTime, type Board, type Friend, type Mood } from './model'

export function BoardView({ board, friend, onFriends, onInvite, onHistory, onJournal, onScore, onExplain, connection }: {
  board: Board
  friend: Friend | undefined
  onFriends: () => void
  onInvite: () => void
  onHistory: () => void
  onJournal: () => void
  onScore: (sign: 1 | -1) => void
  onExplain: () => void
  connection?: string
}) {
  const [direction, setDirection] = useState<'outgoing' | 'incoming'>('outgoing')
  const events = board.events.filter(event => event.friendship_id === friend?.id).slice(0, 3)
  const status = friend?.status
  const latest = board.journal[0]

  return <>
    <div className="page-title">
      <h1>Ghostboard<span>.</span></h1>
      {connection && <span className={`connection ${connection === 'Live' ? 'connection-live' : ''}`}><i />{connection}</span>}
    </div>
    <div className="board-grid">
      <div className="point-column">
        {friend
          ? <>
            <button type="button" className="friend-selector" aria-label="Freunde anzeigen" onClick={onFriends}>
              <Avatar profile={friend.profile} />
              <span className="friend-selector-copy"><strong>{friend.profile.name}</strong>
                <small>{status ? moods.find(mood => mood.value === status.mood)?.label + ' drauf' : 'Eure Freundschaft'}</small>
              </span>
              <ChevronRight className="friend-chevron" size={18} />
            </button>
            <ScoreCard friend={friend} direction={direction} onDirection={setDirection} onExplain={onExplain} />
            <div className="score-actions">
              <button className="button button-secondary" onClick={() => onScore(-1)}><ArrowDownLeft size={20} /> Abziehen</button>
              <button className="button button-primary" onClick={() => onScore(1)}><Plus size={21} /> Ghosten</button>
            </div>
          </>
          : <div className="empty-board">
            <img src="/ghost.webp" alt="" />
            <div>
              <h2>Wer ist dein Ghost?</h2>
              <p>Lad jemanden ein und startet bei 0 G.</p>
              <button className="button button-primary" onClick={onInvite}><UserRoundPlus size={19} /> Freund einladen</button>
            </div>
          </div>}
      </div>
      <div className="activity-column">
        <section className="recent-section" aria-labelledby="recent-heading">
          <div className="section-title">
            <h2 id="recent-heading">Letzte Aktivität</h2>
            <button className="text-button" onClick={onHistory}>Verlauf <ArrowRight size={15} /></button>
          </div>
          {events.length
            ? <EventList events={events} board={board} />
            : <p className="empty-line">Hier landen eure ersten Ghosting-Punkte.</p>}
        </section>
        <button className="checkin-teaser" onClick={onJournal}>
          {latest ? <MoodFace mood={latest.mood} /> : <span className="teaser-icon"><SmilePlus size={22} strokeWidth={2} /></span>}
          <span>
            <strong>Dein Check-in</strong>
            <small>{latest ? `Zuletzt ${moods.find(mood => mood.value === latest.mood)?.label?.toLowerCase()}` : 'Wie fühlst du dich gerade?'}</small>
          </span>
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  </>
}

export function FriendsView({ board, friendId, onSelect, onInvite, onOpenStatus }: {
  board: Board
  friendId?: string
  onSelect: (id: string) => void
  onInvite: () => void
  onOpenStatus: (friend: Friend) => void
}) {
  return <div className="narrow-page">
    <div className="page-title">
      <h1>Freunde<span>.</span></h1>
      <button className="icon-button solid-icon" aria-label="Freund einladen" onClick={onInvite}><UserRoundPlus size={21} /></button>
    </div>
    {board.friends.length > 0
      ? <ul className="friend-list">
        {board.friends.map(friend => <li key={friend.id} className={`friend-card ${friend.id === friendId ? 'friend-current' : ''}`}>
          <button className="friend-card-main" onClick={() => onSelect(friend.id)}>
            <Avatar profile={friend.profile} size="large" />
            <span className="friend-card-name"><strong>{friend.profile.name}</strong><small>{number(friend.outgoing)} G von dir</small></span>
            <ChevronRight size={19} />
          </button>
          {friend.status && <button className="friend-status" onClick={() => onOpenStatus(friend)}>
            <MoodFace mood={friend.status.mood} small />
            <span><strong>{moods.find(mood => mood.value === friend.status?.mood)?.label}</strong>
              {friend.status.note && <small>{friend.status.note}</small>}
            </span>
            <time dateTime={friend.status.created_at}>{relativeTime(friend.status.created_at)}</time>
          </button>}
        </li>)}
      </ul>
      : <EmptyState icon={<UsersRound size={25} />} title="Hier ist noch Funkstille."><p>Teile einen Einladungslink, um jemanden hinzuzufügen.</p></EmptyState>}
    <button className="button button-primary full list-action" onClick={onInvite}><Plus size={20} /> Freund einladen</button>
  </div>
}

export function HistoryView({ board, onBack }: { board: Board; onBack: () => void }) {
  const [filter, setFilter] = useState<'all' | 'incoming' | 'outgoing'>('all')
  const events = board.events.filter(event => filter === 'all' || (filter === 'incoming' ? event.target_id === board.profile.id : event.actor_id === board.profile.id))
  return <div className="narrow-page">
    <div className="page-title">
      <h1>Verlauf<span>.</span></h1>
      <button className="icon-button" aria-label="Zum Ghostboard" onClick={onBack}><ArrowLeft size={20} /></button>
    </div>
    <div className="form-segment history-filter" role="group" aria-label="Verlauf filtern">
      <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Alles</button>
      <button aria-pressed={filter === 'outgoing'} onClick={() => setFilter('outgoing')}>Von dir</button>
      <button aria-pressed={filter === 'incoming'} onClick={() => setFilter('incoming')}>An dich</button>
    </div>
    {events.length ? <EventList events={events} board={board} />
      : <EmptyState icon={<Activity size={25} />} title="Noch keine Punkte."><p>Hier siehst du die Punkte und Gründe in der Reihenfolge, in der sie passiert sind.</p></EmptyState>}
  </div>
}

export function JournalView({ board, onSave, onHide }: {
  board: Board
  onSave: (mood: Mood, note: string, shared: boolean, nonce: string) => Promise<void>
  onHide: () => Promise<void>
}) {
  const [mood, setMood] = useState<Mood | null>(null)
  const [note, setNote] = useState('')
  const [shared, setShared] = useState(false)
  const [busy, setBusy] = useState(false)
  const [hiding, setHiding] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef<{ payload: string; id: string } | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!mood || busy) return
    const payload = JSON.stringify([mood, note.trim(), shared])
    if (attempt.current?.payload !== payload) attempt.current = { payload, id: randomId() }
    setBusy(true)
    setError('')
    try {
      await onSave(mood, note.trim(), shared, attempt.current.id)
      setNote('')
      setMood(null)
      setShared(false)
      attempt.current = null
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Speichern hat nicht geklappt.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="narrow-page">
    <div className="page-title"><h1>Check-in<span>.</span></h1></div>
    <form className="journal-form" onSubmit={submit}>
      <h2>Wie geht’s dir?</h2>
      <div className="mood-options" role="group" aria-label="Stimmung auswählen">
        {moods.map(feeling => <button key={feeling.value} type="button" disabled={busy} aria-pressed={mood === feeling.value} onClick={() => setMood(feeling.value)}>
          <MoodFace mood={feeling.value} /><span>{feeling.label}</span>
        </button>)}
      </div>
      <label className="field-label" htmlFor="journal-note">Deine Notiz <span>optional</span></label>
      <textarea id="journal-note" disabled={busy} rows={3} maxLength={180} placeholder="Was geht dir durch den Kopf?" value={note} onChange={event => setNote(event.target.value)} />
      <label className="share-toggle">
        <span className="share-toggle-icon">{shared ? <UsersRound size={19} /> : <LockKeyhole size={18} />}</span>
        <span><strong>Mit Freunden teilen</strong><small>{shared ? 'Deine Freunde sehen diesen Status.' : 'Dieser Eintrag bleibt privat.'}</small></span>
        <input type="checkbox" role="switch" disabled={busy} checked={shared} onChange={event => setShared(event.target.checked)} />
        <span className="toggle-track" aria-hidden="true" />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary full" disabled={busy || !mood}><Heart size={19} />{busy ? 'Speichert …' : 'Check-in speichern'}</button>
    </form>
    {board.status && <div className="shared-status">
      <MoodFace mood={board.status.mood} small />
      <span><strong>Gerade geteilt</strong><small>{moods.find(feeling => feeling.value === board.status?.mood)?.label}{board.status.note ? ` · ${board.status.note}` : ''}</small></span>
      <button className="text-button" disabled={hiding} onClick={async () => {
        setHiding(true)
        setError('')
        try {
          await onHide()
        } catch (issue) {
          setError(issue instanceof Error ? issue.message : 'Dein Status konnte nicht ausgeblendet werden.')
        } finally {
          setHiding(false)
        }
      }}>Ausblenden</button>
    </div>}
    <div className="section-title journal-title"><h2>Dein Journal</h2><BookHeart size={19} /></div>
    {board.journal.length
      ? <ul className="event-list journal-list">
        {board.journal.map(entry => <li className="event-row" key={entry.id}>
          <MoodFace mood={entry.mood} />
          <div className="event-text"><p>{entry.note || moods.find(feeling => feeling.value === entry.mood)?.label}</p>
            <small><time dateTime={entry.created_at}>{relativeTime(entry.created_at)}</time></small>
          </div>
        </li>)}
      </ul>
      : <p className="empty-line">Deine Check-ins erscheinen hier.</p>}
  </div>
}

export function NoBoard({ issue, onRetry }: { issue: string; onRetry: () => void }) {
  return <EmptyState icon={<Ghost size={26} />} title={issue ? 'Kurz Funkstille.' : 'Ghosted lädt …'}>
    {issue && <><p role="alert">{issue}</p><button className="button button-primary" onClick={onRetry}>Erneut versuchen</button></>}
  </EmptyState>
}
