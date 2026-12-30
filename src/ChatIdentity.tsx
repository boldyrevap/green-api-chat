import type { Chat } from './chats'
import { Brand } from './Brand'
import { Icon } from './Icon'
import styles from './Messenger.module.css'

const palettes = [
  ['#418dff', '#4550db'], ['#a381ff', '#7340d8'], ['#fa8262', '#da4155'],
  ['#18bbb1', '#007a8f'], ['#f77bb0', '#ce307c'], ['#629fff', '#2167d8'],
  ['#8579ec', '#4b44ba'],
]

export function title(chat: Chat) {
  return chat.name || (chat.phone ? '+' + chat.phone : 'Чат ' + chat.id)
}

export function Avatar({ chat }: { chat: Chat }) {
  const initials = chat.name?.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('')
  const colors = palettes[Math.abs(Number(chat.id.replace(/\D/g, '').slice(-4)) + chat.provider.length) % palettes.length]!
  return <span aria-hidden="true" className={styles.avatar}
    style={{ background: `linear-gradient(145deg, ${colors.join(', ')})` }}>
    {initials || <Icon name="phone" />}
    <span className={styles.badge}><Brand provider={chat.provider} size={19} /></span>
  </span>
}

export const clock = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' })

