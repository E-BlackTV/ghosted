import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDownLeft, ArrowRight, Check, Copy, Ghost, Link2, LockKeyhole, Share2, Sparkles } from 'lucide-react'
import { createInvite, hosted, liveAvailable, login, register } from './backend'
import { copyText } from './components'
import { randomId, type Friend } from './model'

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Das hat gerade nicht geklappt.'
}

export function ScoreForm({ friend, sign, onSend }: {
  friend: Friend
  sign: 1 | -1
  onSend: (points: number, reason: string, nonce: string) => Promise<void>
}) {
  const presets = sign > 0 ? [25, 50, 100, 200] : [10, 25, 50, 100]
  const reasons = sign > 0 ? ['Witz auf meine Kosten', 'Frech geworden'] : ['War lieb', 'Hat mir geholfen']
  const [amount, setAmount] = useState(sign > 0 ? '100' : '25')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef<{ payload: string; id: string } | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const points = Number(amount) * sign
    const note = reason.trim()
    if (!note || !Number.isInteger(points) || Math.abs(points) < 1 || Math.abs(points) > 999) {
      setError('Wähle 1 bis 999 Punkte und gib einen kurzen Grund an.')
      return
    }
    const payload = JSON.stringify([points, note])
    if (attempt.current?.payload !== payload) attempt.current = { payload, id: randomId() }
    setBusy(true)
    setError('')
    try {
      await onSend(points, note, attempt.current.id)
    } catch (issue) {
      setError(message(issue))
    } finally {
      setBusy(false)
    }
  }

  return <form className="sheet-form" onSubmit={submit}>
    <p className="sheet-caption">Für <strong>{friend.profile.name}</strong></p>
    <label className="field-label" htmlFor="points">Punkte</label>
    <div className="amount-field">
      <span aria-hidden="true">{sign > 0 ? '+' : '−'}</span>
      <input id="points" disabled={busy} type="number" inputMode="numeric" min="1" max="999" step="1" value={amount} onChange={event => setAmount(event.target.value)} required />
      <span className="amount-unit">G</span>
    </div>
    <div className="preset-list" aria-label="Schnellauswahl">
      {presets.map(value => <button key={value} type="button" disabled={busy} aria-pressed={Number(amount) === value} onClick={() => setAmount(String(value))}>
        {sign === 1 ? '+' : '−'}{value}
      </button>)}
    </div>
    <label className="field-label" htmlFor="reason">Was war los?</label>
    <input id="reason" disabled={busy} placeholder={sign > 0 ? 'Der Grund fürs Ghosting …' : 'Was war nett?'} value={reason} onChange={event => setReason(event.target.value)} maxLength={100} required />
    <div className="suggestion-list">
      {reasons.map(option => <button key={option} type="button" disabled={busy} onClick={() => setReason(option)}>{option}</button>)}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button button-primary full" disabled={busy}>
      {sign > 0 ? <Ghost size={20} /> : <ArrowDownLeft size={20} />}
      {busy ? 'Speichert …' : sign > 0 ? 'Punkte vergeben' : 'Punkte abziehen'}
    </button>
  </form>
}

export function AuthForm({ invited, initialMode = 'new', onRegistered, onLoggedIn }: {
  invited: boolean
  initialMode?: 'new' | 'login'
  onRegistered: (code: string) => void | Promise<void>
  onLoggedIn: () => void
}) {
  const [mode, setMode] = useState<'new' | 'login'>(initialMode)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!liveAvailable) return <div className="sheet-form">
    <p className="sheet-caption">Ghosted braucht einen eingerichteten Online-Speicher.</p>
  </div>

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !value.trim()) return
    setBusy(true)
    setError('')
    try {
      if (mode === 'new') await onRegistered(await register(value.trim()))
      else {
        await login(value)
        onLoggedIn()
      }
    } catch (issue) {
      setError(message(issue))
    } finally {
      setBusy(false)
    }
  }

  return <form className="sheet-form" onSubmit={submit}>
    {mode === 'login'
      ? <p className="sheet-caption">{hosted
          ? 'Nutze deinen Zugangscode. Wenn du noch im Browser eingeloggt bist, findest du einen Einmalcode unter Profil → Gerät verbinden.'
          : 'Dein Zugangscode öffnet dein bestehendes Profil.'}</p>
      : <p className="sheet-caption">{invited
          ? 'Du hast eine Einladung. Mit einem Profil kannst du sie annehmen.'
          : 'Ein Name genügt. Mit deinem Zugangscode kannst du dein Profil später wieder öffnen.'}</p>}
    <div className="form-segment" role="group" aria-label="Profil">
      <button type="button" disabled={busy} aria-pressed={mode === 'new'} onClick={() => { setValue(''); setError(''); setMode('new') }}>Neues Profil</button>
      <button type="button" disabled={busy} aria-pressed={mode === 'login'} onClick={() => { setValue(''); setError(''); setMode('login') }}>Mit Code anmelden</button>
    </div>
    <label className="field-label" htmlFor="auth-input">{mode === 'new' ? 'Dein Name' : 'Dein Zugangscode'}</label>
    {mode === 'new'
      ? <input id="auth-input" disabled={busy} value={value} maxLength={24} placeholder="Wie nennen dich deine Leute?" autoComplete="nickname" required onChange={event => setValue(event.target.value)} />
      : <input id="auth-input" disabled={busy} value={value} maxLength={42} placeholder={hosted ? "Zugangscode oder Gerätecode" : "Zugangscode eingeben"} autoComplete="off" autoCapitalize="characters" spellCheck={false} required onChange={event => setValue(event.target.value)} />}
    {error && <p role="alert" className="form-error">{error}</p>}
    <button className="button button-primary full" disabled={busy || !value.trim()}>
      {busy ? 'Einen Moment …' : mode === 'new' ? (invited ? 'Profil erstellen und Einladung annehmen' : 'Profil erstellen') : 'Anmelden'}
      <ArrowRight size={19} />
    </button>
  </form>
}

export function RecoveryPanel({ code, onDone, device = false, busy = false, error: serverError }: { code: string; onDone: () => void; device?: boolean; busy?: boolean; error?: string }) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  return <div className="sheet-form">
    <p className="sheet-caption">{device
      ? 'Öffne Ghosted auf dem anderen Gerät oder über das Homescreen-Icon. Wähle Anmelden und füge diesen Einmalcode ein. Er gilt zehn Minuten.'
      : 'Mit diesem Code meldest du dich wieder an. Speichere ihn privat, zum Beispiel im Passwortmanager.'}</p>
    <input className="copy-field" aria-label={device ? 'Gerätecode' : 'Zugangscode'} value={code} readOnly onFocus={event => event.target.select()} />
    {(error || serverError) && <p className="form-error" role="alert">{error || serverError}</p>}
    <div className="button-stack">
      <button className="button button-secondary full" onClick={async () => {
        try {
          await copyText(code)
          setCopied(true)
          setError('')
        } catch (issue) {
          setError(message(issue))
        }
      }}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? 'Kopiert' : 'Code kopieren'}</button>
      <button className="button button-primary full" disabled={busy} onClick={onDone}>{device ? 'Fertig' : 'Code gesichert'} <ArrowRight size={19} /></button>
    </div>
  </div>
}

export function InvitePanel() {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    void createInvite().then(link => {
      if (active) setUrl(link)
    }, issue => {
      if (active) setError(message(issue))
    })
    return () => { active = false }
  }, [attempt])

  return <div className="sheet-form">
    <p className="sheet-caption">Schick den Link an eine Person. Er ist einmal nutzbar und bleibt sieben Tage gültig.</p>
    {url
      ? <>
        <div className="invite-field"><Link2 size={18} /><input className="copy-field" aria-label="Einladungslink" value={url} readOnly onFocus={event => event.target.select()} /></div>
        <div className="button-stack">
          <button className="button button-primary full" onClick={async () => {
            try {
              await copyText(url)
              setError('')
              setCopied(true)
            } catch (issue) {
              setError(message(issue))
            }
          }}>{copied ? <Check size={19} /> : <Copy size={18} />}{copied ? 'Link kopiert' : 'Link kopieren'}</button>
          {typeof navigator.share === 'function' && <button className="button button-secondary full" onClick={async () => {
            try {
              await navigator.share({ title: 'Ghosted', text: 'Lust auf eine Runde Ghosted?', url })
            } catch (issue) {
              if (!(issue instanceof DOMException && issue.name === 'AbortError')) setError('Teilen ging gerade nicht. Kopiere den Link.')
            }
          }}><Share2 size={18} /> Link teilen</button>}
        </div>
      </>
      : error
        ? <button className="button button-secondary full" onClick={() => { setError(''); setAttempt(value => value + 1) }}>Erneut versuchen</button>
        : <p className="load-line" role="status">Link wird erstellt …</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>
}

export function ExplainPanel() {
  return <div className="sheet-form">
    <div className="rule-amount"><Ghost size={28} /> 1 G = 1 Minute</div>
    <ul className="rule-list">
      <li><Ghost size={18} /><span>Frech gewesen? Gib Punkte für symbolische Funkstille.</span></li>
      <li><Sparkles size={18} /><span>War lieb? Zieh Punkte ab. Ein Minus ist Nettigkeitsguthaben.</span></li>
      <li><LockKeyhole size={18} /><span>Eure Punkte und Gründe bleiben zwischen euch.</span></li>
    </ul>
  </div>
}
