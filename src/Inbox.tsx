import { useEffect, useState, type Dispatch } from 'react'
import { flushSync } from 'react-dom'
import type { Client } from './api'
import type { Action } from './chats'
import { startPolling } from './notifications'
import styles from './Messenger.module.css'

// One mounted instance owns one consumer. Adding a different account leaves it running.
export function Inbox({ api, dispatch }: { api: Client; dispatch: Dispatch<Action> }) {
  const [status, setStatus] = useState('')
  const [directory, setDirectory] = useState('Загружаем чаты…')
  const { provider } = api
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const load = setTimeout(async () => {
      try {
        const contacts = await api.directory(signal)
        if (signal.aborted) return
        dispatch({ type: 'directory', provider, contacts })
        setDirectory('')
      } catch {
        if (!signal.aborted) setDirectory('Список недоступен. Можно создать чат по номеру.')
      }
    }, 0)
    const stop = startPolling(api, message => {
      flushSync(() => dispatch({ type: 'message', provider, message }))
    }, setStatus)
    return () => {
      clearTimeout(load)
      controller.abort()
      stop()
    }
  }, [api, dispatch, provider])

  return status || directory ? <div role={status ? 'alert' : 'status'} className={styles.status}>
    <strong>{provider}</strong> · {status || directory}
  </div> : null
}
