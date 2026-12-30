import { expect, it, vi } from 'vitest'
import { createClient, normalizePhone } from './api'
import { chatsReducer } from './chats'
import { parseEvent } from './notifications'

it('matches a WhatsApp reply by phone while sending to the server-issued LID', () => {
  const phone = '70000000001'
  const original = chatsReducer({ chats: [] }, {
    type: 'directory', provider: 'WhatsApp', contacts: [{ id: phone + '@c.us', name: 'Test' }],
  })
  const created = chatsReducer(original, {
    type: 'create', provider: 'WhatsApp', contact: { id: '123@lid', phone },
  })
  const replied = chatsReducer(created, { type: 'message', provider: 'WhatsApp', message: {
    id: '1', time: 1, chatId: phone + '@c.us', text: 'reply', outgoing: false,
  } })
  expect(replied.chats).toHaveLength(1)
  expect(replied.chats[0]).toMatchObject({ name: 'Test', id: '123@lid', unread: [], messages: [{ text: 'reply' }] })
})

it('rejects a mismatched account before consuming notifications', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ stateInstance: 'authorized' }))
    .mockResolvedValueOnce(Response.json({ typeInstance: 'telegram', incomingWebhook: 'yes' })))
  const api = createClient('3100000000', 'test', 'https://api.green-api.com', 'MAX')
  await expect(api.connect()).rejects.toThrow(/другому мессенджеру/)
  expect(() => parseEvent({ instanceData: { idInstance: 1, typeInstance: 'telegram' },
    typeWebhook: 'outgoingMessageStatus' }, '1', 'WhatsApp')).toThrow()
})

it('checks WhatsApp using a string chat ID and accepts a returned LID', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ existsWhatsapp: true, chatId: '44@lid' }))
  vi.stubGlobal('fetch', fetcher)
  const api = createClient('1100000000', 'test', 'https://api.green-api.com', 'WhatsApp')
  expect(await api.checkAccount('12025550123')).toBe('44@lid')
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('/checkWhatsapp/'),
    expect.objectContaining({ body: '{"chatId":"12025550123@c.us"}' }))
})

it('checks international Telegram numbers without applying the MAX country restriction', async () => {
  expect(normalizePhone('81901234567', 'Telegram')).toBe('81901234567')
  expect(normalizePhone('+1 202 555 0123', 'Telegram')).toBe('12025550123')
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ exist: true, chatId: '101' }))
  vi.stubGlobal('fetch', fetcher)
  const api = createClient('5100000000', 'test', 'https://api.green-api.com', 'Telegram')
  expect(await api.checkAccount('12025550123')).toBe('101')
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('/checkAccount/'),
    expect.objectContaining({ body: '{"phoneNumber":12025550123}' }))
})

it.each([
  [{ wid: '70000000001@c.us', typeAccount: 'personal', countryInstance: 'ru' }, true],
  [{}, false], [{ wid: '70000000001@c.us' }, false],
  [{ typeInstance: 'v3', wid: '70000000001@c.us', typeAccount: 'personal', countryInstance: 'ru' }, false],
] as const)('checks the WhatsApp signature without guessing the provider (%j)', async (fields, valid) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ stateInstance: 'authorized' }))
    .mockResolvedValueOnce(Response.json({ ...fields, webhookUrl: '', incomingWebhook: 'yes' })))
  const api = createClient('1100000000', 'test', 'https://api.green-api.com', 'WhatsApp')
  if (valid) await expect(api.connect()).resolves.toBeUndefined()
  else await expect(api.connect()).rejects.toThrow(/другому мессенджеру/)
})

const provider = 'WhatsApp'
const phone = '70000000001'
const address = phone + '@c.us'
const lid = '123@lid'
const link = { type: 'directory' as const, provider: 'WhatsApp' as const, contacts: [{ id: lid, phone }] }
const message = (chatId: string, id: string, time: number, outgoing = false) => ({
  type: 'message' as const, provider: 'WhatsApp' as const, message: { id, chatId, time, outgoing, text: id },
})

function separateChats() {
  let state = chatsReducer({ chats: [] }, message(address, 'first', 1000))
  state = chatsReducer(state, message(address, 'both', 2000))
  state = chatsReducer(state, message(lid, 'both', 2000))
  state = chatsReducer(state, message(lid, 'later', 3000))
  state = chatsReducer(state, { type: 'select', key: provider + ':' + address })
  return chatsReducer(state, { type: 'draft', key: state.active!, draft: 'A' })
}

it('joins late identifiers, retains the selection and blocks sending conflicting drafts', () => {
  const state = chatsReducer(separateChats(), { type: 'draft', key: provider + ':' + lid, draft: 'B' })
  const joined = chatsReducer(state, link)
  expect(joined.active).toBe(state.active)
  expect(joined.chats).toHaveLength(1)
  expect(joined.chats[0]).toMatchObject({
    id: lid, key: state.active, unread: [], reviewDraft: true, draft: 'A\n\nB',
    messages: [{ id: 'first' }, { id: 'both' }, { id: 'later' }],
  })
  expect(chatsReducer(joined, { type: 'sending', key: joined.active! })).toBe(joined)
  const edited = chatsReducer(joined, { type: 'draft', key: joined.active!, draft: 'C' })
  expect(edited.chats[0]?.reviewDraft).toBe(false)
})

it('routes both successful and failed sends even if the original row disappeared', () => {
  const key = provider + ':' + lid
  const draft = chatsReducer(separateChats(), { type: 'draft', key, draft: 'B' })
  const joined = chatsReducer(chatsReducer(draft, { type: 'sending', key }), link)
  const sent = chatsReducer(joined, message(lid, 'B', 4000, true))
  expect(sent.chats[0]).toMatchObject({ draft: 'A', pending: [] })
  expect(sent.chats[0]?.messages.at(-1)?.text).toBe('B')
  const failed = chatsReducer(joined, { type: 'failed', key, error: 'Ошибка' })
  expect(failed.chats[0]).toMatchObject({ draft: 'A\n\nB', reviewDraft: true, pending: [] })
})

it('retains the phone and previous LID for replies after GetChats changes the LID', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json([{ id: lid, newChatId: '456@lid', type: 'user' }])))
  const api = createClient('1100000000', 'test', 'https://api.green-api.com', provider)
  const contacts = await api.directory(new AbortController().signal)
  const joined = chatsReducer(separateChats(), link)
  let state = chatsReducer(joined, { type: 'directory', provider, contacts })
  for (const id of [lid, address, '456@lid']) state = chatsReducer(state, message(id, id, 5000))
  expect(state.chats).toHaveLength(1)
  expect(state.chats[0]?.id).toBe('456@lid')
  expect(state.chats[0]?.messages).toHaveLength(6)
})

it('does not guess a destination if a successful WhatsApp lookup omits chatId', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ existsWhatsapp: true })))
  const api = createClient('1100000000', 'test', 'https://api.green-api.com', provider)
  await expect(api.checkAccount(phone)).rejects.toThrow(/неожиданный ответ/)
})

it('deduplicates unread IDs when an inactive chat is linked late', () => {
  let state = chatsReducer({ chats: [] }, message(address, 'same', 3000))
  state = chatsReducer(state, message(lid, 'same', 3000))
  state = chatsReducer(state, message(lid, 'older', 1000))
  expect(chatsReducer(state, link).chats[0]?.unread.sort()).toEqual(['older', 'same'])
})
