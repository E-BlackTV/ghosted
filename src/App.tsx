import { useEffect, useRef, useState } from 'react'
import { Activity, ArrowRight, Bell, Check, ChevronRight, CircleHelp, Download, Ghost, Heart, KeyRound, LogOut, Smartphone, UserRound, UserRoundPlus, UsersRound } from 'lucide-react'
import { acceptInvite, hideStatus, liveAvailable, observeSession, pendingInvite, saveCheckIn, sendScore, signOut, type GhostSession } from './backend'
import { Avatar, MoodFace, Sheet } from './components'
import { demoBoard, moods, randomId, relativeTime, signed, type Board, type CheckIn, type Friend, type Mood, type ScoreEvent } from './model'
import { disablePush, enablePush, pushConfigured, pushEnabled, pushSupported } from './push'
import { AuthForm, ExplainPanel, InvitePanel, RecoveryPanel, ScoreForm } from './sheets'
import { useLiveBoard } from './useLiveBoard'
import { BoardView, FriendsView, HistoryView, JournalView, NoBoard } from './views'

const tabs = [
  { id: 'board', title: 'Board', icon: Ghost },
  { id: 'friends', title: 'Freunde', icon: UsersRound },
  { id: 'history', title: 'Verlauf', icon: Activity },
  { id: 'journal', title: 'Check-in', icon: Heart },
] as const

type Tab = typeof tabs[number]['id']
type Panel = 'auth' | 'recovery' | 'invite' | 'join' | 'plus' | 'minus' | 'settings' | 'install' | 'explain' | 'status' | 'push'
type InstallPrompt = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: string }> }

const demoKey = 'ghosted-demo-v2'
function initialDemo() {
  try {
    const saved = localStorage.getItem(demoKey)
    if (saved) return JSON.parse(saved) as Board
  } catch {
    // The demo still works when storage is disabled.
  }
  return demoBoard()
}

export default function App() {
  const [session, setSession] = useState<GhostSession | null | undefined>(liveAvailable ? undefined : null)
  const [sample, setSample] = useState(initialDemo)
  const [tab, setTab] = useState<Tab>(() => location.hash === '#verlauf' ? 'history' : 'board')
  const [selectedId, setSelectedId] = useState('')
  const [inviteCode, setInviteCode] = useState(pendingInvite)
  const [panel, setPanel] = useState<Panel | null>(() => pendingInvite() ? 'join' : null)
  const [statusFriend, setStatusFriend] = useState<Friend | null>(null)
  const [recovery, setRecovery] = useState('')
  const [working, setWorking] = useState(false)
  const [panelError, setPanelError] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [toast, setToast] = useState<{ text: string; tone: 'normal' | 'signal' } | null>(null)
  const [unread, setUnread] = useState(false)
  const [notifications, setNotifications] = useState(false)
  const [pushRegistration, setPushRegistration] = useState<ServiceWorkerRegistration | null>(null)
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null)
  const [installed, setInstalled] = useState(() => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  function notify(text: string, tone: 'normal' | 'signal' = 'normal') {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ text, tone })
    toastTimer.current = setTimeout(() => setToast(null), 4200)
  }

  const live = useLiveBoard(session?.user.id, event => {
    const sender = live.board?.friends.find(friend => friend.profile.id === event.actor_id)?.profile.name
    notify(`${sender ?? 'Du bekommst'} ${signed(event.delta)} G${sender ? ' für dich' : ''} · ${event.reason}`, 'signal')
    if (tab !== 'history') setUnread(true)
  })
  const board = session ? live.board : session === null ? sample : null
  const demo = session === null
  const selected = board?.friends.find(friend => friend.id === selectedId) ?? board?.friends[0]

  useEffect(() => observeSession(setSession), [])

  useEffect(() => {
    try {
      localStorage.setItem(demoKey, JSON.stringify(sample))
    } catch {
      // Private browsing can disable local storage.
    }
  }, [sample])

  useEffect(() => {
    function onHash() {
      const code = pendingInvite()
      setInviteCode(code)
      if (location.hash === '#verlauf') {
        setTab('history')
        setUnread(false)
        window.scrollTo({ top: 0 })
      }
      if (code) {
        setPanelError('')
        setPanel('join')
      }
    }
    const connection = () => setOnline(navigator.onLine)
    const prompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPrompt)
    }
    const appInstalled = () => {
      setInstalled(true)
      setInstallPrompt(null)
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('online', connection)
    window.addEventListener('offline', connection)
    window.addEventListener('beforeinstallprompt', prompt)
    window.addEventListener('appinstalled', appInstalled)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('online', connection)
      window.removeEventListener('offline', connection)
      window.removeEventListener('beforeinstallprompt', prompt)
      window.removeEventListener('appinstalled', appInstalled)
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])

  useEffect(() => {
    const user = session?.user.id
    if (!user || panel !== 'push' || !pushSupported()) return
    let active = true
    void navigator.serviceWorker.ready.then(registration => {
      if (active) setPushRegistration(registration)
      return pushEnabled(user)
    }).then(value => {
      if (active) setNotifications(value)
    }).catch(() => undefined)
    return () => { active = false }
  }, [session?.user.id, panel])

  async function togglePush() {
    if (working || !session || !pushRegistration) return
    setPanelError('')
    if (!pushSupported()) {
      setPanelError('Öffne Ghosted als Homescreen-App und aktiviere Benachrichtigungen dort.')
      return
    }
    setWorking(true)
    try {
      if (notifications) await disablePush()
      else await enablePush(session.user.id, pushRegistration)
      setNotifications(!notifications)
    } catch (issue) {
      setPanelError(issue instanceof Error ? issue.message : 'Benachrichtigungen konnten nicht geändert werden.')
    } finally {
      setWorking(false)
    }
  }

  function show(next: Panel | null) {
    setPanelError('')
    setPanel(next)
  }

  function go(next: Tab) {
    if (next === 'history') setUnread(false)
    if (tab === next) return
    setTab(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  async function addFriend() {
    if (!session) {
      show('auth')
      return
    }
    if (!inviteCode || working) return
    setWorking(true)
    setPanelError('')
    try {
      const id = await acceptInvite(inviteCode)
      history.replaceState(null, '', location.pathname + location.search)
      setInviteCode('')
      setSelectedId(id)
      await live.reload()
      show(null)
      go('board')
      notify('Ihr seid jetzt verbunden.')
    } catch (issue) {
      setPanelError(issue instanceof Error ? issue.message : 'Einladung konnte nicht angenommen werden.')
    } finally {
      setWorking(false)
    }
  }

  async function score(points: number, reason: string, nonce: string) {
    if (!selected) return
    if (demo) {
      const event: ScoreEvent = {
        id: nonce, friendship_id: selected.id, target_id: selected.profile.id, actor_id: sample.profile.id,
        delta: points, reason, created_at: new Date().toISOString(),
      }
      setSample(current => ({
        ...current,
        friends: current.friends.map(friend => friend.id === selected.id ? { ...friend, outgoing: friend.outgoing + points } : friend),
        events: [event, ...current.events].slice(0, 100),
      }))
    } else {
      await sendScore(selected.id, points, reason, nonce)
      await live.reload()
    }
    if (typeof navigator.vibrate === 'function') navigator.vibrate(12)
    show(null)
    notify(`${signed(points)} G für ${selected.profile.name}`)
  }

  async function checkIn(mood: Mood, note: string, shared: boolean, nonce: string) {
    if (demo) {
      const entry: CheckIn = { id: nonce, mood, note, shared, created_at: new Date().toISOString() }
      setSample(current => ({ ...current, journal: [entry, ...current.journal].slice(0, 50), status: shared ? entry : current.status }))
    } else {
      await saveCheckIn(mood, note, shared, nonce)
      await live.reload()
    }
    notify(shared ? 'Check-in als Status geteilt.' : 'Privat im Journal gespeichert.')
  }

  async function removeStatus() {
    if (demo) setSample(current => ({ ...current, status: null }))
    else {
      await hideStatus()
      await live.reload()
    }
    notify('Dein Status ist ausgeblendet.')
  }

  function invite() {
    show(demo ? 'auth' : 'invite')
  }

  function closePanel() {
    show(null)
  }

  async function install() {
    if (installPrompt) {
      try {
        await installPrompt.prompt()
        const choice = await installPrompt.userChoice
        if (choice.outcome === 'accepted') setInstalled(true)
      } catch {
        show('install')
      } finally {
        setInstallPrompt(null)
      }
    } else {
      show('install')
    }
  }

  async function logout() {
    if (!liveAvailable || working) return
    setWorking(true)
    try {
      await disablePush().catch(() => undefined)
      await signOut()
    } catch (issue) {
      setPanelError(issue instanceof Error ? issue.message : 'Abmelden ging gerade nicht. Versuch es erneut.')
      return
    } finally {
      setWorking(false)
    }
    setRecovery('')
    setNotifications(false)
    setSelectedId('')
    setUnread(false)
    closePanel()
    go('board')
    notify('Du bist abgemeldet.')
  }

  const panelTitle: Record<Panel, string> = {
    auth: 'Echte Runde starten', recovery: 'Dein Zugangscode', invite: 'Freund einladen',
    join: 'Du bist eingeladen', plus: 'Punkte vergeben', minus: 'Punkte abziehen',
    settings: 'Dein Profil', install: 'Auf deinen Homescreen', explain: 'So zählt Ghosting',
    status: statusFriend?.profile.name ?? 'Geteilter Status', push: 'Benachrichtigungen',
  }

  const connection = !online ? 'Offline' : live.connected ? 'Live' : live.issue ? 'Getrennt' : 'Verbinde …'

  return <div className="app-shell">
    <header className="masthead">
      <button className="brand" aria-label="Ghosted – zum Board" onClick={() => go('board')}>
        <img src="/icons/icon-192.png" alt="" width="38" height="38" />
        <span>ghosted<span className="brand-period">.</span></span>
      </button>
      <button className="profile-button" aria-label="Profil öffnen" onClick={() => show('settings')}>
        {demo || !board ? <UserRound size={19} /> : <Avatar profile={board.profile} size="small" />}
      </button>
    </header>

    <main id="main-content">
      {demo && <div className="demo-banner">
        <span className="demo-mark">Demo</span>
        <span className="demo-caption">Nur auf diesem Gerät</span>
        <button onClick={() => show(inviteCode ? 'join' : 'auth')}>Echte Runde <ArrowRight size={15} /></button>
      </div>}

      {!board && <NoBoard issue={live.issue} onRetry={() => { void live.reload() }} />}
      {board && tab === 'board' && <BoardView
        key={selected?.id ?? board.profile.id}
        board={board} friend={selected} connection={session ? connection : undefined}
        onFriends={() => go('friends')} onHistory={() => go('history')} onJournal={() => go('journal')}
        onInvite={invite} onExplain={() => show('explain')} onScore={sign => show(sign === 1 ? 'plus' : 'minus')}
      />}
      {board && tab === 'friends' && <FriendsView
        board={board} friendId={selected?.id} onInvite={invite}
        onSelect={id => { setSelectedId(id); go('board') }}
        onOpenStatus={friend => { setStatusFriend(friend); show('status') }}
      />}
      {board && tab === 'history' && <HistoryView board={board} onBack={() => go('board')} />}
      {board && tab === 'journal' && <JournalView board={board} onSave={checkIn} onHide={removeStatus} />}
    </main>

    <nav className="tab-bar" aria-label="Navigation">
      {tabs.map(({ id, title, icon: Icon }) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>
        <span className="tab-icon"><Icon size={21} strokeWidth={2} />{id === 'history' && unread && <i className="tab-unread" />}</span>
        <span>{title}</span>
      </button>)}
    </nav>

    <div className="toast-region" role="status" aria-live="polite">
      {toast && <div className="toast">{toast.tone === 'signal' ? <Bell size={18} /> : <Check size={18} />}<span>{toast.text}</span></div>}
    </div>

    {panel && <Sheet key={panel} title={panelTitle[panel]} onClose={closePanel} dismissible={panel !== 'recovery' && (!working || panel === 'push')}>
      {panel === 'auth' && <AuthForm invited={!!inviteCode} onRegistered={code => { setRecovery(code); show('recovery') }} onLoggedIn={() => show(inviteCode ? 'join' : null)} />}
      {panel === 'recovery' && <RecoveryPanel code={recovery} onDone={() => show(inviteCode ? 'join' : null)} />}
      {panel === 'invite' && <InvitePanel />}
      {panel === 'join' && <div className="sheet-form">
        <p className="sheet-caption">Nimm die Einladung an, damit ihr gegenseitig Punkte vergeben und geteilte Check-ins sehen könnt.</p>
        {panelError && <p className="form-error" role="alert">{panelError}</p>}
        <button className="button button-primary full" disabled={working || session === undefined} onClick={() => { void addFriend() }}>
          <UserRoundPlus size={19} />{working ? 'Wird angenommen …' : session ? 'Einladung annehmen' : 'Weiter zum Profil'}
        </button>
      </div>}
      {(panel === 'plus' || panel === 'minus') && selected && <ScoreForm friend={selected} sign={panel === 'plus' ? 1 : -1} onSend={score} />}
      {panel === 'explain' && <ExplainPanel />}
      {panel === 'status' && statusFriend?.status && <div className="status-panel">
        <MoodFace mood={statusFriend.status.mood} />
        <strong>{moods.find(feeling => feeling.value === statusFriend.status?.mood)?.label}</strong>
        {statusFriend.status.note && <p>{statusFriend.status.note}</p>}
        <time dateTime={statusFriend.status.created_at}>{relativeTime(statusFriend.status.created_at)}</time>
      </div>}
      {panel === 'settings' && <div className="sheet-form">
        {board && !demo && <div className="settings-person"><Avatar profile={board.profile} /><strong>{board.profile.name}</strong></div>}
        <div className="settings-list">
          {demo && <button onClick={() => show(inviteCode ? 'join' : 'auth')}><UserRoundPlus size={20} /><span>Echte Runde starten</span><ChevronRight size={17} /></button>}
          <button onClick={() => { void install() }}><Smartphone size={20} /><span>{installed ? 'Homescreen-App' : 'Zum Homescreen hinzufügen'}</span><ChevronRight size={17} /></button>
          {!demo && pushConfigured && <button onClick={() => show('push')}><Bell size={20} /><span>Benachrichtigungen</span><ChevronRight size={17} /></button>}
          <button onClick={() => show('explain')}><CircleHelp size={20} /><span>Wie funktionieren die Punkte?</span><ChevronRight size={17} /></button>
          {!demo && recovery && <button onClick={() => show('recovery')}><KeyRound size={20} /><span>Zugangscode ansehen</span><ChevronRight size={17} /></button>}
          {!demo && <button disabled={working} onClick={() => { void logout() }}><LogOut size={20} /><span>Abmelden</span><ChevronRight size={17} /></button>}
        </div>
        {panelError && <p role="alert" className="form-error">{panelError}</p>}
      </div>}
      {panel === 'push' && <div className="sheet-form">
        <p className="sheet-caption">Ghosted kann dir neue Punkte auch bei geschlossener App melden. Den Grund siehst du im Verlauf.</p>
        {!pushSupported() && <p className="sheet-caption">Auf dem iPhone öffnest du Ghosted dafür über das Homescreen-Icon.</p>}
        {panelError && <p role="alert" className="form-error">{panelError}</p>}
        {pushSupported()
          ? <button className="button button-primary full" disabled={working || !pushRegistration} onClick={() => { void togglePush() }}>
            <Bell size={19} />{working ? 'Wird eingestellt …' : notifications ? 'Auf diesem Gerät ausschalten' : 'Auf diesem Gerät einschalten'}
          </button>
          : <button className="button button-secondary full" onClick={() => { void install() }}><Smartphone size={19} />Homescreen-Anleitung</button>}
      </div>}
      {panel === 'install' && <div className="sheet-form">
        <span className="section-icon"><Download size={23} /></span>
        {installed
          ? <p className="sheet-caption">Ghosted ist bereits als Homescreen-App geöffnet.</p>
          : <ul className="install-list">
            <li><strong>iPhone · Safari</strong><span>Teilen → Zum Home-Bildschirm → Hinzufügen.</span></li>
            <li><strong>Nothing · Chrome</strong><span>Drei-Punkte-Menü → Zum Startbildschirm hinzufügen → Installieren.</span></li>
          </ul>}
      </div>}
    </Sheet>}
  </div>
}
