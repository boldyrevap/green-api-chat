import { afterEach, expect, it, vi } from 'vitest'
import { ApiError } from './api'
import { chatsReducer } from './chats'
import { parseEvent, startPolling } from './notifications'

const body = {
  instanceData: { idInstance: 1, typeInstance: 'v3' },
  typeWebhook: 'incomingMessageReceived', timestamp: 1800000000, idMessage: '100',
  senderData: { chatId: '1' },
  messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Привет' } },
}
const item = { receiptId: 7, body }
const fake = () => ({ id: '1', provider: 'MAX' as const, receive: vi.fn(), acknowledge: vi.fn() })
afterEach(() => { vi.useRealTimers() })

it('routes by chat ID, deduplicates per chat and preserves the active draft', () => {
  const message = parseEvent(body, '1')!
  const selected = chatsReducer({ chats: [] }, { type: 'create', provider: 'MAX', contact: { id: '2' } })
  const draft = chatsReducer(selected, { type: 'draft', key: 'MAX:2', draft: 'test' })
  const state = chatsReducer(draft, { type: 'message', provider: 'MAX', message })
  expect(chatsReducer(state, { type: 'message', provider: 'MAX', message })).toBe(state)
  expect(state).toMatchObject({ active: 'MAX:2', chats: [{ unread: [message.id] }, { draft: 'test' }] })
  expect(chatsReducer(state, { type: 'select', key: 'MAX:1' }).chats[0]?.unread).toEqual([])
})

it('keeps a quick reply after a send in the same second and inserts older history before both', () => {
  const reply = parseEvent(body, '1')!
  const sent = { ...reply, id: 's', outgoing: true, time: reply.time + 520 }
  const first = chatsReducer({ chats: [] }, { type: 'message', provider: 'MAX', message: sent })
  const next = chatsReducer(first, { type: 'message', provider: 'MAX', message: reply })
  const state = chatsReducer(next, { type: 'message', provider: 'MAX', message: { ...reply, id: 'old', time: reply.time - 1000 } })
  expect(state.chats[0]?.messages.map(m => m.id)).toEqual(['old', 's', '100'])
})

it('parses text with URLs, filters known events and rejects foreign notifications', () => {
  const messageData = { typeMessage: 'extendedTextMessage', extendedTextMessageData: { text: 'https://example.org' } }
  expect(parseEvent({ ...body, messageData }, '1')?.text).toBe('https://example.org')
  expect(parseEvent({ ...body, messageData: { ...messageData, typeMessage: 'quotedMessage' } }, '1')?.text)
    .toBe('https://example.org')
  expect(parseEvent({ ...body, typeWebhook: 'outgoingMessageStatus' }, '1')).toBeNull()
  expect(() => parseEvent({ ...body, instanceData: { idInstance: 2 } }, '1')).toThrow()
})

it('awaits processing and deletion, then recovers after a failed acknowledgement', async () => {
  vi.useFakeTimers()
  const api = fake()
  api.receive.mockResolvedValueOnce(item).mockResolvedValueOnce(item).mockResolvedValue(null)
  api.acknowledge.mockRejectedValueOnce(new ApiError('offline', true))
  const accept = vi.fn()
  const report = vi.fn()
  const stop = startPolling(api, accept, report)
  await vi.advanceTimersByTimeAsync(999)
  expect(api.receive).toHaveBeenCalledTimes(1)
  expect(accept.mock.invocationCallOrder[0]).toBeLessThan(api.acknowledge.mock.invocationCallOrder[0]!)
  await vi.advanceTimersByTimeAsync(151)
  expect(api.acknowledge).toHaveBeenCalledTimes(2)
  expect(report).toHaveBeenLastCalledWith('')
  stop()
})

it.each([
  undefined, { idInstance: 1 }, { idInstance: 2, typeInstance: 'v3' },
  { idInstance: [1], typeInstance: 'v3' }, { idInstance: 1, typeInstance: 'telegram' },
])(
  'leaves notifications without matching instance information untouched (%j)', async instanceData => {
    vi.useFakeTimers()
    const api = fake()
    api.receive.mockResolvedValue({ ...item, body: { ...body, instanceData } })
    const accept = vi.fn()
    startPolling(api, accept, vi.fn())
    await vi.advanceTimersByTimeAsync(5000)
    expect(accept).not.toHaveBeenCalled()
    expect(api.acknowledge).not.toHaveBeenCalled()
    expect(api.receive).toHaveBeenCalledTimes(1)
  },
)

it('preserves invalid data and stops instead of draining the queue', async () => {
  vi.useFakeTimers()
  const api = fake()
  api.receive.mockResolvedValue({ ...item, body: { ...body, messageData: {} } })
  const report = vi.fn()
  startPolling(api, vi.fn(), report)
  await vi.advanceTimersByTimeAsync(60000)
  expect(api.acknowledge).not.toHaveBeenCalled()
  expect(api.receive).toHaveBeenCalledTimes(1)
  expect(report).toHaveBeenCalledWith(expect.stringContaining('оставлено'))
})

it('never acknowledges a message when the consumer fails', async () => {
  vi.useFakeTimers()
  const api = fake()
  api.receive.mockResolvedValue(item)
  const report = vi.fn()
  startPolling(api, () => { throw new Error('test failure') }, report)
  await vi.advanceTimersByTimeAsync(10000)
  expect(api.acknowledge).not.toHaveBeenCalled()
  expect(report).toHaveBeenCalledWith(expect.stringContaining('Приём остановлен'))
})

it('aborts in-flight receive and ignores late completion', async () => {
  vi.useFakeTimers()
  const api = fake()
  const pending = Promise.withResolvers<unknown>()
  api.receive.mockReturnValue(pending.promise)
  const accept = vi.fn()
  const stop = startPolling(api, accept, vi.fn())
  await vi.advanceTimersByTimeAsync(60000)
  expect(api.receive).toHaveBeenCalledTimes(1)
  stop()
  expect(api.receive.mock.calls[0]?.[0].aborted).toBe(true)
  pending.resolve(item)
  await vi.advanceTimersByTimeAsync(10000)
  expect(accept).not.toHaveBeenCalled()
  expect(api.acknowledge).not.toHaveBeenCalled()
})

it.each([-1, 0.1, '1', Number.MAX_SAFE_INTEGER + 1])('does not consume invalid receipt %j', async receiptId => {
  vi.useFakeTimers()
  const api = fake()
  api.receive.mockResolvedValue({ ...item, receiptId })
  const accept = vi.fn()
  startPolling(api, accept, vi.fn())
  await vi.advanceTimersByTimeAsync(5000)
  expect(accept).not.toHaveBeenCalled()
  expect(api.acknowledge).not.toHaveBeenCalled()
  expect(api.receive).toHaveBeenCalledTimes(1)
})
