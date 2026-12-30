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
  expect(replied.chats[0]).toMatchObject({ name: 'Test', id: '123@lid', unread: 0, messages: [{ text: 'reply' }] })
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
