import { Fragment, memo, useLayoutEffect, useRef, useState } from 'react'
import { Avatar, title, clock } from './ChatIdentity'
import { limits } from './providers'
import type { Chat } from './chats'
import { Icon } from './Icon'
import styles from './Conversation.module.css'

type Props = {
  chat: Chat
  back: () => void
  change: (draft: string) => void
  send: () => void
}

const calendar = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' })

export function Conversation({ chat, back, change, send }: Props) {
  const history = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)
  const { messages, error } = chat
  const sending = Boolean(chat.pending?.length)
  const draft = chat.draft || chat.pending?.[0]?.draft || ''
  const last = messages.at(-1)
  const today = calendar.format(new Date())
  const limit = limits[chat.provider]
  const tooLong = draft.trim().length > limit

  function scrollDown() {
    const element = history.current
    if (element) element.scrollTop = element.scrollHeight
  }

  useLayoutEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) input.current?.focus()
    const observer = new ResizeObserver(() => { if (pinned.current) scrollDown() })
    observer.observe(history.current!)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (pinned.current || last?.outgoing) scrollDown()
  }, [last])

  useLayoutEffect(() => {
    const field = input.current!
    field.style.height = 'auto'
    field.style.height = field.scrollHeight + 'px'
  }, [draft])

  return <section className={styles.chat} aria-label="Диалог" onKeyDown={e => {
    if (e.key === 'Escape' && !e.nativeEvent.isComposing) back()
  }}>
    <header>
      <button className={styles.back} aria-label="К чатам" onClick={back}><Icon name="back" /></button>
      <Avatar chat={chat} />
      <div className={styles.identity}>
        <h2>{title(chat)}</h2>
        <small>{chat.provider}{chat.name && chat.phone && ' · +' + chat.phone}</small>
      </div>
    </header>

    <div className={styles.history} role="log" tabIndex={0} aria-label="Сообщения" ref={history}
      onScroll={event => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
        pinned.current = scrollHeight - scrollTop - clientHeight < 60
        setAway(!pinned.current)
      }}>
      <MessageStream messages={messages} today={today} />
    </div>

    <div className={styles.bottom}>
      {away && <button className={styles.jump} aria-label="К последнему сообщению" onClick={scrollDown}>
        <Icon name="down" />
      </button>}
      {(error || tooLong) && <div role="alert">{error || `Максимальная длина сообщения — ${limit} символов.`}</div>}
      <form className={styles.composer} onSubmit={event => {
        event.preventDefault()
        send()
        input.current?.focus()
      }}>
        <textarea value={draft} aria-label="Сообщение" ref={input} rows={1}
          onChange={event => change(event.target.value)} readOnly={sending}
          placeholder="Сообщение" onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (!event.repeat) event.currentTarget.form?.requestSubmit()
            }
          }} />
        <button aria-label={sending ? 'Отправляем' : 'Отправить'} disabled={sending || chat.reviewDraft || !draft.trim() || tooLong}>
          {sending ? <span className={styles.spinner} /> : <Icon name="send" size={25} />}
        </button>
      </form>
    </div>
  </section>
}

const MessageStream = memo(function MessageStream({ messages, today }: {
  messages: Chat['messages']; today: string
}) {
  return <div className={styles.stream}>
    {!messages.length && <span className={styles.empty}>Напишите первое сообщение</span>}
    {messages.map((message, index) => {
      const previous = messages[index - 1]
      const day = calendar.format(message.time)
      const newDay = !previous || day !== calendar.format(previous.time)
      return <Fragment key={message.id}>
        {newDay && <span className={styles.date}>{day === today ? 'Сегодня' : day}</span>}
        <div className={styles.bubble} data-outgoing={message.outgoing}
          data-grouped={!newDay && previous?.outgoing === message.outgoing}>
          <span dir="auto">{message.text}</span>
          <time dateTime={new Date(message.time).toISOString()}>
            {clock.format(message.time)}
            {message.outgoing && <span aria-label="Принято GREEN-API" title="Принято GREEN-API">
              <Icon name="check" size={15} />
            </span>}
          </time>
        </div>
      </Fragment>
    })}
  </div>
})
