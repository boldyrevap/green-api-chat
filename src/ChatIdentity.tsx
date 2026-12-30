import type { Chat } from './chats'
import { Icon } from './Icon'
import styles from './Messenger.module.css'

export function title(chat: Chat) {
  return chat.name || (chat.phone ? '+' + chat.phone : 'Чат ' + chat.id)
}

export function Avatar({ chat }: { chat: Chat }) {
  const initials = chat.name?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')
  const hue = (Number(chat.id.slice(-4)) * 67 + 150) % 360
  return <span aria-hidden="true" className={styles.avatar}
    style={{ background: `linear-gradient(145deg, hsl(${hue} 88% 68%), hsl(${hue + 29} 80% 47%))` }}>
    {initials || <Icon name="phone" />}
  </span>
}

export const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' })

