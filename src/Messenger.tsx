import { useEffect, useReducer, useRef, useState, type SubmitEvent } from 'react'
import { flushSync } from 'react-dom'
import { errorText, messageLimit, normalizePhone, type Client } from './api'
import { chatsReducer, type Chat } from './chats'
import { startPolling } from './notifications'
import { title, Avatar, clock } from './ChatIdentity'
import { Conversation } from './Conversation'
import { Icon } from './Icon'
import styles from './Messenger.module.css'

export function Messenger({ api, onDisconnect }: { api: Client; onDisconnect: () => void }) {
  const [state, dispatch] = useReducer(chatsReducer, { chats: [] })
  const [status, setStatus] = useState('')
  const [creating, setCreating] = useState(false)
  const active = state.chats.find(c => c.id === state.active)
  const selected = useRef<HTMLButtonElement>(null)

  useEffect(() => startPolling(api, message => {
    // Commit the text to the local conversation before acknowledging the receipt.
    flushSync(() => dispatch({ type: 'message', message }))
  }, setStatus), [api])

  async function send(chat: Chat) {
    const text = chat.draft.trim()
    if (!text || chat.sending || text.length > messageLimit) return
    const { id } = chat
    dispatch({ type: 'sending', id })
    try {
      const idMessage = await api.send(id, text)
      dispatch({ type: 'message', message: { id: idMessage, chatId: id, text, time: Date.now(), outgoing: true } })
    } catch (reason) {
      dispatch({ type: 'failed', id, error: `${errorText(reason)} Отправка не подтверждена. Перед повтором проверьте чат в MAX.` })
    }
  }

  function back() {
    const button = selected.current
    dispatch({ type: 'back' })
    requestAnimationFrame(() => button?.focus())
  }

  return <main className={styles.app}>
    {status && <div role="alert" className={styles.status}>{status}</div>}
    <div className={styles.shell} data-active={!!active}>
      <aside className={styles.sidebar} aria-label="Список чатов">
        <header className={styles.top}>
          <img src="./mark.svg" alt="MAX" width="36" height="36" />
          <h1>Чаты</h1>
          <button className={styles.action} aria-label="Новый чат" title="Новый чат"
            onClick={() => setCreating(true)}><Icon name="write" /></button>
        </header>
        <div className={styles.list}>
          {!state.chats.length && <div className={styles.empty}>
            <Icon name="chat" size={40} />
            <strong>Здесь появятся чаты</strong>
            <button onClick={() => setCreating(true)}>Написать по номеру</button>
          </div>}
          {state.chats.map(chat => {
            const last = chat.messages.at(-1)
            const current = active?.id === chat.id
            return <button key={chat.id} aria-current={current} ref={current ? selected : undefined}
              className={styles.row} onClick={() => dispatch({ type: 'select', id: chat.id })}>
              <Avatar chat={chat} />
              <span className={styles.preview}>
                <strong>{title(chat)}</strong>
                <span data-unread={chat.unread > 0}>{chat.draft && !chat.sending ? <><em>Черновик · </em>{chat.draft}</> :
                  last ? (last.outgoing ? 'Вы: ' : '') + last.text : 'Нет сообщений'}</span>
              </span>
              <span className={styles.meta}>
                {last && <time>{clock.format(last.time)}</time>}
                {chat.unread > 0 && <b>{chat.unread}</b>}
              </span>
            </button>
          })}
        </div>
        <footer className={styles.session}>
          <span className={styles.light} data-error={!!status} />
          <span>Инстанс {api.id}</span>
          <button aria-label="Отключиться" title="Отключиться и очистить чаты" onClick={onDisconnect}>
            <Icon name="exit" />
          </button>
        </footer>
      </aside>
      {active ? <Conversation key={active.id} chat={active} back={back}
        change={draft => dispatch({ type: 'draft', id: active.id, draft })} send={() => send(active)} /> :
        <section className={styles.start}>
          <span>Выберите чат или <button onClick={() => setCreating(true)}>создайте новый</button></span>
        </section>}
    </div>
    {creating && <NewChat api={api} close={() => setCreating(false)} open={(id, phone) => {
      dispatch({ type: 'select', id, phone })
      setCreating(false)
    }} />}
  </main>
}

function NewChat({ api, close, open }: {
  api: Client; close: () => void; open: (id: string, phone: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const lookup = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector('input')?.focus()
    return () => {
      lookup.current?.abort()
      element.close()
    }
  }, [])

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const phone = normalizePhone(String(new FormData(event.currentTarget).get('phone')))
    if (!phone) return setError('Введите полный номер с кодом +7 или +375.')
    setBusy(true)
    setError('')
    const controller = new AbortController()
    lookup.current = controller
    try {
      const chatId = await api.checkAccount(phone, controller.signal)
      if (!controller.signal.aborted) open(chatId, phone)
    } catch (reason) {
      if (controller.signal.aborted) return
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return <dialog className={styles.dialog} ref={dialog} onCancel={close} aria-labelledby="new-chat">
    <form onSubmit={submit} noValidate>
      <header>
        <h2 id="new-chat">Новый чат</h2>
        <button type="button" aria-label="Закрыть" onClick={close}><Icon name="close" /></button>
      </header>
      <label>Номер телефона
        <span className="field"><Icon name="phone" size={20} />
          <input name="phone" type="tel" autoComplete="off" placeholder="+7 или +375" required readOnly={busy}
            onChange={() => setError('')} />
        </span>
      </label>
      {error && <div role="alert">{error}</div>}
      <button className="primary" disabled={busy}>{busy ? 'Ищем в MAX…' : 'Создать чат'}</button>
    </form>
  </dialog>
}
