import type { Message } from './notifications'

export type Chat = {
  id: string
  name?: string
  phone?: string
  messages: Message[]
  unread: number
  draft: string
  sending?: boolean
  error?: string
}

type State = { active?: string; chats: Chat[] }
type Action =
  | { type: 'select'; id: string; phone?: string }
  | { type: 'back' }
  | { type: 'draft'; id: string; draft: string }
  | { type: 'sending'; id: string }
  | { type: 'failed'; id: string; error: string }
  | { type: 'message'; message: Message }

export function chatsReducer(state: State, action: Action): State {
  if (action.type === 'back') return { ...state, active: undefined }
  const id = action.type === 'message' ? action.message.chatId : action.id
  const chat: Chat = state.chats.find(c => c.id === id) ??
    { id, messages: [], unread: 0, draft: '' }

  function update(patch: Partial<Chat>) {
    return { ...state, chats: state.chats.map(c => c.id === id ? { ...c, ...patch } : c) }
  }
  function promote(patch: Partial<Chat>) {
    return [{ ...chat, ...patch }, ...state.chats.filter(c => c.id !== id)]
  }
  switch (action.type) {
    case 'select': {
      const patch = { unread: 0, phone: action.phone ?? chat.phone }
      const chats = state.chats.includes(chat) ? update(patch).chats : promote(patch)
      return { active: id, chats }
    }
    case 'draft': return update({ draft: action.draft, error: undefined })
    case 'sending': return update({ sending: true, error: undefined })
    case 'failed': return update({ sending: false, error: action.error })
    case 'message': {
      const m = action.message
      const sent = m.outgoing ? { sending: false, draft: '', error: undefined } : {}
      if (chat.messages.some(entry => entry.id === m.id)) return m.outgoing ? update(sent) : state
      const messages = [...chat.messages, m]
      // MAX timestamps have second precision. Keep insertion order within each second.
      const second = (entry: Message) => Math.floor(entry.time / 1000)
      const previous = chat.messages.at(-1)
      if (previous && second(previous) > second(m)) messages.sort((a, b) => second(a) - second(b))
      const unread = chat.unread + Number(!m.outgoing && state.active !== id)
      return { ...state, chats: promote({ ...sent, messages, unread, name: m.name || chat.name }) }
    }
  }
}
