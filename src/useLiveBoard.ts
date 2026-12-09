import { useCallback, useEffect, useRef, useState } from 'react'
import { db, hosted, loadBoard } from './backend'
import type { Board, ScoreEvent } from './model'

export function useLiveBoard(userId: string | undefined, onScore: (event: ScoreEvent) => void) {
  const [snapshot, setSnapshot] = useState<{ userId: string; board: Board } | null>(null)
  const [issue, setIssue] = useState('')
  const [connected, setConnected] = useState(false)
  const latest = useRef(0)
  const knownEvents = useRef<{ userId: string; ids: Set<string> } | null>(null)
  const currentUser = useRef(userId)
  const scoreListener = useRef(onScore)
  currentUser.current = userId
  scoreListener.current = onScore

  const reload = useCallback(async () => {
    if (!userId) return null
    const request = ++latest.current
    try {
      const board = await loadBoard()
      if (currentUser.current !== userId) return null
      if (request === latest.current) {
        if (hosted) {
          const known = knownEvents.current
          if (known?.userId === userId) {
            const incoming = board.events.find(event => event.target_id === userId && !known.ids.has(event.id))
            if (incoming) scoreListener.current(incoming)
          }
          knownEvents.current = { userId, ids: new Set(board.events.map(event => event.id)) }
          setConnected(true)
        }
        setSnapshot({ userId, board })
        setIssue('')
      }
      return board
    } catch (error) {
      if (currentUser.current === userId && request === latest.current) {
        setIssue(error instanceof Error ? error.message : 'Verbindung unterbrochen.')
        if (hosted) setConnected(false)
      }
      return null
    }
  }, [userId])

  useEffect(() => {
    if (hosted && userId) {
      const refresh = () => {
        if (document.visibilityState === 'visible') void reload()
      }
      void reload()
      const interval = setInterval(refresh, 5200)
      window.addEventListener('focus', refresh)
      window.addEventListener('online', refresh)
      document.addEventListener('visibilitychange', refresh)
      return () => {
        clearInterval(interval)
        window.removeEventListener('focus', refresh)
        window.removeEventListener('online', refresh)
        document.removeEventListener('visibilitychange', refresh)
      }
    }
    if (!db || !userId) {
      setConnected(false)
      setIssue('')
      setSnapshot(null)
      return
    }
    const client = db
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const update = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { void reload() }, 60)
    }
    const foreground = () => {
      if (document.visibilityState === 'visible') update()
    }
    void reload()
    const channel = client.channel('ghosted:' + userId)
      .on('postgres_changes', { schema: 'public', table: 'friendships', event: 'INSERT' }, update)
      .on('postgres_changes', { schema: 'public', table: 'statuses', event: 'INSERT' }, update)
      .on('postgres_changes', { schema: 'public', table: 'statuses', event: 'UPDATE' }, update)
      .on('postgres_changes', { schema: 'public', table: 'score_events', event: 'INSERT' }, payload => {
        if (!active) return
        const score = payload.new as ScoreEvent
        if (score.target_id === userId) scoreListener.current(score)
        update()
      })
      .subscribe(status => {
        if (!active) return
        setConnected(status === 'SUBSCRIBED')
        if (status === 'SUBSCRIBED') update()
      })

    window.addEventListener('online', foreground)
    document.addEventListener('visibilitychange', foreground)
    const interval = setInterval(foreground, 15_000)
    return () => {
      active = false
      clearTimeout(timer)
      clearInterval(interval)
      window.removeEventListener('online', foreground)
      document.removeEventListener('visibilitychange', foreground)
      void client.removeChannel(channel)
    }
  }, [userId, reload])

  return { board: snapshot?.userId === userId ? snapshot?.board : null, connected, issue, reload }
}
