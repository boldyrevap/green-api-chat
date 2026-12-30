import { expect, it, vi } from 'vitest'
import { createClient, normalizePhone, suggestedUrl } from './api'

const id = '3100000000'
const token = 'dummy-test-only'
const host = 'https://3100.api.green-api.com'
const api = () => createClient(id, token, host)

it.each([
  ['+7 (000) 000-00-01', '70000000001'], ['8 000 000 00 01', '70000000001'],
  ['+375 00 000 00 01', '375000000001'], ['', null], ['abc70000000001', null],
  ['+80000000001', null], ['++70000000001', null], ['1234', null], ['+12025550100', null],
])('normalizes %s', (raw, expected) => expect(normalizePhone(raw)).toBe(expected))

it('restricts the API origin and credential path segments', () => {
  expect(suggestedUrl(id)).toBe(host)
  expect(createClient('310000001', token, host).id).toBe('310000001')
  expect(() => createClient('0', token, host)).toThrow()
  expect(() => createClient('9007199254740993', token, host)).toThrow()
  for (const bad of [host + '.invalid', host + '@example.org', 'http://api.green-api.com', host + '/path']) {
    expect(() => createClient(id, token, bad)).toThrow()
  }
  expect(() => createClient('12/3', token, host)).toThrow()
  expect(() => createClient(id, '../foo', host)).toThrow()
})

it('uses the console host and the MAX HTTP contract', async () => {
  const mock = vi.fn()
  vi.stubGlobal('fetch', mock)
  for (const result of [{ stateInstance: 'authorized' },
    { typeInstance: 'v3', incomingWebhook: 'yes', webhookUrl: '' }, { exist: true, chatId: '55' },
    { idMessage: '90071992547409930' }, null, { result: true }]) {
    mock.mockResolvedValueOnce(Response.json(result))
  }
  const client = createClient(id, token, 'https://3502.api.green-api.com/')
  const signal = new AbortController().signal
  await client.connect()
  const chatId = await client.checkAccount('70000000001')
  expect(await client.send(chatId, 'Текст 🪐')).toBe('90071992547409930')
  expect(await client.receive(signal)).toBeNull()
  await client.acknowledge(42, signal)
  const base = `https://3502.api.green-api.com/waInstance${id}/`
  expect(mock.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
    [base + 'getStateInstance/' + token, 'GET', undefined],
    [base + 'getSettings/' + token, 'GET', undefined],
    [base + 'checkAccount/' + token, 'POST', '{"phoneNumber":70000000001}'],
    [base + 'sendMessage/' + token, 'POST', '{"chatId":"55","message":"Текст 🪐"}'],
    [base + 'receiveNotification/' + token + '?receiveTimeout=25', 'GET', undefined],
    [base + 'deleteNotification/' + token + '/42', 'DELETE', undefined],
  ])
})

it('sanitizes errors, handles empty replies and never retries a send', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(token, { status: 403 }))
    .mockResolvedValueOnce(new Response('')).mockRejectedValueOnce(new Error(token))
  vi.stubGlobal('fetch', fetcher)
  const client = api()
  await expect(client.connect()).rejects.toThrow(/Проверьте/)
  expect(await client.receive(new AbortController().signal)).toBeNull()
  await expect(client.send('1', 'test')).rejects.toThrow(/^Нет ответа\. Проверьте сеть и адрес API\.$/)
  expect(fetcher).toHaveBeenCalledTimes(3)
})

it.each([
  { typeInstance: 'telegram', incomingWebhook: 'yes' },
  { typeInstance: 'v3', incomingWebhook: 'no', webhookUrl: '' },
  { typeInstance: 'v3', incomingWebhook: 'yes' },
  { typeInstance: 'v3', incomingWebhook: 'yes', webhookUrl: 'https://example.org' },
])('rejects an incompatible instance before polling (%j)', async settings => {
  const mock = vi.fn().mockResolvedValueOnce(Response.json({ stateInstance: 'authorized' }))
    .mockResolvedValueOnce(Response.json(settings))
  vi.stubGlobal('fetch', mock)
  await expect(api().connect()).rejects.toThrow()
  expect(mock).toHaveBeenCalledTimes(2)
})

it('cancels a dismissed lookup without closing the session', async () => {
  const mock = vi.fn().mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
  })).mockResolvedValueOnce(Response.json({ exist: true, chatId: '5' }))
  vi.stubGlobal('fetch', mock)
  const client = api()
  const lookup = new AbortController()
  const result = client.checkAccount('70000000001', lookup.signal)
  lookup.abort()
  await expect(result).rejects.toThrow()
  expect(await client.checkAccount('70000000002')).toBe('5')
  expect(mock.mock.calls[1]?.[1].signal.aborted).toBe(false)
})

it('disconnect cancels lookup, send and receive together', async () => {
  const mock = vi.fn().mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
  }))
  vi.stubGlobal('fetch', mock)
  const client = api()
  const pending = [client.checkAccount('70000000001'), client.send('42', 'test'), client.receive(new AbortController().signal)]
  client.disconnect()
  expect((await Promise.allSettled(pending)).every(result => result.status === 'rejected')).toBe(true)
  expect(mock.mock.calls.every(([, options]) => options.signal.aborted)).toBe(true)
})

it('rejects unauthorized instances, missing users and negative acknowledgements', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ stateInstance: 'notAuthorized' }))
    .mockResolvedValueOnce(Response.json({ exist: false })).mockResolvedValueOnce(Response.json({ result: false })))
  const client = api()
  await expect(client.connect()).rejects.toThrow(/Завершите вход/)
  await expect(client.checkAccount('70000000000')).rejects.toThrow(/не найден/)
  await expect(client.acknowledge(1, new AbortController().signal)).rejects.toMatchObject({ retryable: true })
})

it('distinguishes quota and account availability from an unknown phone', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ status: false }))
    .mockResolvedValueOnce(new Response(null, { status: 469 }))
    .mockResolvedValueOnce(new Response(null, { status: 466 }))
    .mockResolvedValueOnce(new Response(null, { status: 403 })))
  const client = api()
  await expect(client.checkAccount('70000000001')).rejects.toThrow(/статус/)
  await expect(client.checkAccount('70000000001')).rejects.toThrow(/лимит проверок/)
  await expect(client.send('1', 'A')).rejects.toThrow(/лимит тарифа/)
  await expect(client.send('1', 'B')).rejects.toThrow(/Отправка запрещена/)
})
