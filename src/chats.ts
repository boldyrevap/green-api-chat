import type { Message } from './notifications'
import type { Contact, Provider } from './providers'

export type Chat = Contact & {
  key: string
  provider: Provider
  messages: Message[]
  unread: number
  draft: string
  sending?: boolean
  error?: string
}

type State = { active?: string; chats: Chat[] }
export type Action =
  | { type: 'select'; key: string }
  | { type: 'create'; provider: Provider; contact: Contact }
  | { type: 'directory'; provider: Provider; contacts: Contact[] }
  | { type: 'disconnect'; provider: Provider }
  | { type: 'back' }
  | { type: 'draft'; key: string; draft: string }
  | { type: 'sending'; key: string }
  | { type: 'failed'; key: string; error: string }
  | { type: 'message'; provider: Provider; message: Message }

function newChat(provider: Provider, contact: Contact): Chat {
  return { ...contact, key: provider + ':' + contact.id, provider, messages: [], unread: 0, draft: '' }
}

// The same WhatsApp user may be addressed by phone or by the LID returned by CheckWhatsapp.
function aliases(provider: Provider, contact: Contact) {
  const keys = [provider + ':' + contact.id]
  if (provider === 'WhatsApp' && contact.phone) keys.push(provider + ':' + contact.phone + '@c.us')
  return keys
}

function joinDirectory(chats: Chat[], provider: Provider, contacts: Contact[]) {
  const result = [...chats]
  const index = new Map<string, number>()
  function remember(chat: Chat, position: number) {
    for (const key of aliases(chat.provider, chat)) index.set(key, position)
  }
  result.forEach(remember)
  for (const contact of contacts) {
    const position = aliases(provider, contact).map(key => index.get(key)).find(i => i !== undefined)
    if (position === undefined) {
      const chat = newChat(provider, contact)
      remember(chat, result.push(chat) - 1)
    } else {
      const old = result[position]!
      const id = contact.id.endsWith('@lid') ? contact.id : old.id
      const chat = { ...old, id, phone: contact.phone || old.phone, name: old.name || contact.name }
      result[position] = chat
      remember(chat, position)
    }
  }
  return result
}

export function chatsReducer(state: State, action: Action): State {
  function update(key: string, patch: Partial<Chat>): State {
    return { ...state, chats: state.chats.map(c => c.key === key ? { ...c, ...patch } : c) }
  }
  switch (action.type) {
    case 'back': return { ...state, active: undefined }
    case 'select': return { ...update(action.key, { unread: 0 }), active: action.key }
    case 'directory': return { ...state, chats: joinDirectory(state.chats, action.provider, action.contacts) }
    case 'create': {
      const { provider, contact } = action
      const chats = joinDirectory(state.chats, provider, [contact])
      const matches = aliases(provider, contact)
      const chat = chats.find(c => aliases(c.provider, c).some(key => matches.includes(key)))!
      return { active: chat.key, chats: [{ ...chat, unread: 0 }, ...chats.filter(c => c !== chat)] }
    }
    case 'disconnect': {
      const chats = state.chats.filter(c => c.provider !== action.provider)
      return { chats, active: chats.some(c => c.key === state.active) ? state.active : undefined }
    }
    case 'draft': return update(action.key, { draft: action.draft, error: undefined })
    case 'sending': return update(action.key, { sending: true, error: undefined })
    case 'failed': return update(action.key, { sending: false, error: action.error })
    case 'message': {
      const { provider, message: m } = action
      const chat = state.chats.find(c => aliases(c.provider, c).includes(provider + ':' + m.chatId))
        ?? newChat(provider, { id: m.chatId })
      const sent = m.outgoing ? { sending: false, draft: '', error: undefined } : {}
      if (chat.messages.some(entry => entry.id === m.id)) return m.outgoing ? update(chat.key, sent) : state
      const messages = [...chat.messages, m]
      // MAX timestamps have second precision. Keep insertion order within each second.
      const second = (entry: Message) => Math.floor(entry.time / 1000)
      const previous = chat.messages.at(-1)
      if (previous && second(previous) > second(m)) messages.sort((a, b) => second(a) - second(b))
      const unread = chat.unread + Number(!m.outgoing && state.active !== chat.key)
      const next = { ...chat, ...sent, messages, unread, name: m.name || chat.name }
      return { ...state, chats: [next, ...state.chats.filter(c => c !== chat)] }
    }
  }
}
