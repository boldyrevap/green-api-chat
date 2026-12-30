import { useEffect, useReducer, useRef, useState, type SubmitEvent } from 'react'
import { Inbox } from './Inbox'
import { Connections } from './Connections'
import { Brand, ProviderPicker } from './Brand'
import { limits, providers, type Provider } from './providers'
import { errorText, normalizePhone, type Client } from './api'
import { chatsReducer, type Chat } from './chats'
import { title, Avatar, clock } from './ChatIdentity'
import { Conversation } from './Conversation'
import { Icon } from './Icon'
import styles from './Messenger.module.css'

export function Messenger({ clients, onConnect, onDisconnect }: {
  clients: Client[]; onConnect: (client: Client) => void; onDisconnect: (api?: Client) => void
}) {
  const [state, dispatch] = useReducer(chatsReducer, { chats: [] })
  const [filter, setFilter] = useState<Provider | 'Все'>('Все')
  const [managing, setManaging] = useState(false)
  const connected = providers.filter(p => clients.some(c => c.provider === p))
  const visible = state.chats.filter(c => filter === 'Все' || c.provider === filter)
  const [creating, setCreating] = useState(false)
  const active = state.chats.find(c => c.key === state.active)
  const selected = useRef<HTMLButtonElement>(null)

  async function send(chat: Chat) {
    const text = chat.draft.trim()
    const { id, key, provider } = chat
    const api = clients.find(c => c.provider === provider)
    if (!api || !text || chat.sending || text.length > limits[provider]) return
    dispatch({ type: 'sending', key })
    try {
      const idMessage = await api.send(id, text)
      if (api.closed()) return
      dispatch({ type: 'message', provider, message: { id: idMessage, chatId: id, text, time: Date.now(), outgoing: true } })
    } catch (reason) {
      if (api.closed()) return
      dispatch({ type: 'failed', key, error: `${errorText(reason)} Отправка не подтверждена. Перед повтором проверьте чат в ${provider}.` })
    }
  }

  function back() {
    const button = selected.current
    dispatch({ type: 'back' })
    requestAnimationFrame(() => button?.focus())
  }

  return <main className={styles.app}>
    {clients.map(api => <Inbox key={api.id} api={api} dispatch={dispatch} />)}
    <div className={styles.shell} data-active={!!active}>
      <aside className={styles.sidebar} aria-label="Список чатов">
        <header className={styles.top}>
          <span className={styles.symbol}><Icon name="chat" size={25} /></span>
          <h1>Чаты</h1>
          <button className={styles.action} aria-label="Новый чат" title="Новый чат"
            onClick={() => setCreating(true)}><Icon name="write" /></button>
        </header>
        {connected.length > 1 && <div className={styles.filters} role="group" aria-label="Фильтр чатов">
          {(['Все', ...connected] as const).map(p => <button key={p} aria-pressed={p === filter}
            onClick={() => {
              setFilter(p)
              if (p !== 'Все' && p !== active?.provider) dispatch({ type: 'back' })
            }}>{p}</button>)}
        </div>}
        <div className={styles.list}>
          {!visible.length && <div className={styles.empty}>
            <Icon name="chat" size={40} />
            <strong>Здесь появятся чаты</strong>
            <button onClick={() => setCreating(true)}>Написать по номеру</button>
          </div>}
          {visible.map(chat => {
            const last = chat.messages.at(-1)
            const current = active?.key === chat.key
            return <button key={chat.key} aria-current={current} ref={current ? selected : undefined}
              className={styles.row} onClick={() => dispatch({ type: 'select', key: chat.key })}>
              <Avatar chat={chat} />
              <span className={styles.preview}>
                <strong>{title(chat)}<span className={styles.srOnly}> · {chat.provider}</span></strong>
                <span data-unread={chat.unread > 0}>{chat.draft && !chat.sending ? <><em>Черновик · </em>{chat.draft}</> :
                  last ? (last.outgoing ? 'Вы: ' : '') + last.text : chat.provider}</span>
              </span>
              <span className={styles.meta}>
                {last && <time>{clock.format(last.time)}</time>}
                {chat.unread > 0 && <b>{chat.unread}</b>}
              </span>
            </button>
          })}
        </div>
        <footer className={styles.session}>
          <button className={styles.manage} onClick={() => setManaging(true)} aria-label="Подключения">
            <span>{connected.map(p => <Brand key={p} provider={p} size={23} />)}</span>
            Подключения
            {clients.length < providers.length && <b>+</b>}
          </button>
          <button aria-label="Отключиться" title="Отключить все аккаунты и очистить чаты" onClick={() => onDisconnect()}>
            <Icon name="exit" />
          </button>
        </footer>
      </aside>
      {active ? <Conversation key={active.key} chat={active} back={back}
        change={draft => dispatch({ type: 'draft', key: active.key, draft })} send={() => send(active)} /> :
        <section className={styles.start}>
          <span>Выберите чат или <button onClick={() => setCreating(true)}>создайте новый</button></span>
        </section>}
    </div>
    {managing && <Connections clients={clients} close={() => setManaging(false)} connect={api => {
      onConnect(api)
      setFilter('Все')
      setManaging(false)
    }} disconnect={api => {
      onDisconnect(api)
      dispatch({ type: 'disconnect', provider: api.provider })
      setFilter('Все')
      setManaging(false)
    }} />}
    {creating && <NewChat clients={clients} initial={filter === 'Все' ? active?.provider : filter}
      close={() => setCreating(false)} open={(provider, id, phone) => {
        dispatch({ type: 'create', provider, contact: { id, phone } })
        if (filter !== 'Все') setFilter(provider)
        setCreating(false)
      }} />}
  </main>
}

function NewChat({ clients, initial, close, open }: {
  clients: Client[]; initial?: Provider; close: () => void; open: (provider: Provider, id: string, phone: string) => void
}) {
  const [provider, setProvider] = useState(initial ?? clients[0]!.provider)
  const api = clients.find(c => c.provider === provider)!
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
    const phone = normalizePhone(String(new FormData(event.currentTarget).get('phone')), provider)
    if (!phone) return setError(provider === 'MAX' ? 'Введите полный номер с кодом +7 или +375.' : 'Введите полный номер с кодом страны.')
    setBusy(true)
    setError('')
    const controller = new AbortController()
    lookup.current = controller
    try {
      const chatId = await api.checkAccount(phone, controller.signal)
      if (!controller.signal.aborted) open(provider, chatId, phone)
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
      {clients.length > 1 ? <fieldset disabled={busy}>
        <ProviderPicker options={clients.map(c => c.provider)} value={provider}
          change={p => { setError(''); setProvider(p) }} />
      </fieldset> : <strong>{provider}</strong>}
      <label>Номер телефона
        <span className="field"><Icon name="phone" size={20} />
          <input name="phone" type="tel" autoComplete="off" placeholder={provider === 'MAX' ? '+7 или +375' : 'С кодом страны'} required readOnly={busy}
            onChange={() => setError('')} />
        </span>
      </label>
      {error && <div role="alert">{error}</div>}
      <button className="primary" disabled={busy}>{busy ? `Ищем в ${provider}…` : 'Создать чат'}</button>
    </form>
  </dialog>
}
