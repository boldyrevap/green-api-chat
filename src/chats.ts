import type { Message } from './notifications'
import type { Contact, Provider } from './providers'

export type Chat = Contact & {
  key: string
  provider: Provider
  messages: Message[]
  unread: string[]
  draft: string
  pending?: { key: string; id: string; draft: string }[]
  reviewDraft?: boolean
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
  return { ...contact, key: provider + ':' + contact.id, provider, messages: [], unread: [], draft: '' }
}

// Link only addresses explicitly associated by CheckWhatsapp or GetChats.
function aliases(provider: Provider, contact: Contact) {
  const ids = [contact.id, ...(contact.previousIds ?? [])]
  if (provider === 'WhatsApp' && contact.phone) ids.push(contact.phone + '@c.us')
  return ids.map(id => provider + ':' + id)
}

const second = (entry: Message) => Math.floor(entry.time / 1000)
const conflict = 'Объединены два черновика. Отредактируйте текст перед отправкой.'

function combine(a: Chat, b: Chat, active?: string): Chat {
  const unique = new Map([...a.messages, ...b.messages].map(m => [m.id, m]))
  const messages = [...unique.values()].sort((x, y) => second(x) - second(y))
  const drafts = [...new Set([a.draft, b.draft].filter(Boolean))]
  const reviewDraft = a.reviewDraft || b.reviewDraft || drafts.length > 1
  return {
    ...a, messages, name: a.name || b.name, phone: a.phone || b.phone,
    unread: active === a.key ? [] : [...new Set([...a.unread, ...b.unread])],
    pending: [...(a.pending ?? []), ...(b.pending ?? [])],
    draft: drafts.join('\n\n'), reviewDraft, error: reviewDraft ? conflict : a.error || b.error,
  }
}

function joinDirectory(state: State, provider: Provider, contacts: Contact[]) {
  const result = new Map<string, Chat>()
  const index = new Map<string, Chat>()
  function remember(chat: Chat) {
    result.set(chat.key, chat)
    for (const key of aliases(chat.provider, chat)) index.set(key, chat)
  }
  state.chats.forEach(remember)
  for (const contact of contacts) {
    const matches = new Set<Chat>()
    for (const key of aliases(provider, contact)) {
      const match = index.get(key)
      if (match) matches.add(match)
    }
    const found = [...matches]
    let chat = found.find(c => c.key === state.active) ?? found[0] ?? newChat(provider, contact)
    const addresses = new Set(contact.previousIds)
    for (const other of found) {
      addresses.add(other.id)
      other.previousIds?.forEach(id => addresses.add(id))
      if (other.key === chat.key) continue
      result.delete(other.key)
      chat = combine(chat, other, state.active)
    }
    // A stale directory entry must not undo an already known LID migration.
    const obsolete = chat.previousIds?.includes(contact.id)
    const id = contact.id.endsWith('@lid') && !obsolete ? contact.id : chat.id
    addresses.delete(id)
    remember({ ...chat, id, phone: contact.phone || chat.phone, name: chat.name || contact.name,
      previousIds: addresses.size ? [...addresses] : undefined })
  }
  return [...result.values()]
}

export function chatsReducer(state: State, action: Action): State {
  function update(key: string, patch: Partial<Chat>): State {
    return { ...state, chats: state.chats.map(c => c.key === key ? { ...c, ...patch } : c) }
  }
  switch (action.type) {
    case 'back': return { ...state, active: undefined }
    case 'select': return { ...update(action.key, { unread: [] }), active: action.key }
    case 'directory': return { ...state, chats: joinDirectory(state, action.provider, action.contacts) }
    case 'create': {
      const { provider, contact } = action
      const chats = joinDirectory(state, provider, [contact])
      const matches = aliases(provider, contact)
      const chat = chats.find(c => aliases(c.provider, c).some(key => matches.includes(key)))!
      return { active: chat.key, chats: [{ ...chat, unread: [] }, ...chats.filter(c => c !== chat)] }
    }
    case 'disconnect': {
      const chats = state.chats.filter(c => c.provider !== action.provider)
      return { chats, active: chats.some(c => c.key === state.active) ? state.active : undefined }
    }
    case 'draft': return update(action.key, { draft: action.draft, error: undefined, reviewDraft: false })
    case 'sending': {
      const chat = state.chats.find(c => c.key === action.key)
      if (!chat || chat.pending?.length || chat.reviewDraft) return state
      const { key, id, draft } = chat
      return update(key, { pending: [{ key, id, draft }], draft: '', error: undefined })
    }
    case 'failed': {
      const chat = state.chats.find(c => c.pending?.some(p => p.key === action.key))
      const failed = chat?.pending?.find(p => p.key === action.key)
      if (!chat || !failed) return state
      const drafts = [...new Set([chat.draft, failed.draft].filter(Boolean))]
      const reviewDraft = chat.reviewDraft || drafts.length > 1
      return update(chat.key, { pending: chat.pending?.filter(p => p !== failed),
        draft: drafts.join('\n\n'), reviewDraft, error: reviewDraft ? action.error + ' ' + conflict : action.error })
    }
    case 'message': {
      const { provider, message: m } = action
      const chat = state.chats.find(c => aliases(c.provider, c).includes(provider + ':' + m.chatId))
        ?? newChat(provider, { id: m.chatId })
      const sent = m.outgoing ? { pending: chat.pending?.filter(p => p.id !== m.chatId) } : {}
      if (chat.messages.some(entry => entry.id === m.id)) return m.outgoing ? update(chat.key, sent) : state
      const messages = [...chat.messages, m]
      // MAX timestamps have second precision. Keep insertion order within each second.
      const previous = chat.messages.at(-1)
      if (previous && second(previous) > second(m)) messages.sort((a, b) => second(a) - second(b))
      const unread = !m.outgoing && state.active !== chat.key ? [...chat.unread, m.id] : chat.unread
      const next = { ...chat, ...sent, messages, unread, name: m.name || chat.name }
      return { ...state, chats: [next, ...state.chats.filter(c => c !== chat)] }
    }
  }
}
