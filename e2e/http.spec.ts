import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, test } from '@playwright/test'

// A second origin exercises native fetch, OPTIONS and response parsing without live credentials.
test('MAX over HTTP: a failed DELETE causes redelivery without a second bubble', async ({ page }) => {
  const chatId = '9007199254740993'
  const posts: unknown[] = []
  const preflights: string[] = []
  const unexpected: string[] = []
  let acknowledgements = 0
  const server = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    if (req.method === 'OPTIONS') {
      preflights.push(String(req.headers['access-control-request-method']))
      return res.writeHead(204).end()
    }
    const route = req.method + ' ' + req.url
    if (req.method === 'POST') {
      let body = ''
      for await (const chunk of req) body += chunk
      posts.push([req.headers['content-type'], body])
    }
    const json = (body: unknown) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    switch (route) {
      case 'GET /waInstance3100000000/getStateInstance/test': return json({ stateInstance: 'authorized' })
      case 'GET /waInstance3100000000/getChats/test': return json([])
      case 'GET /waInstance3100000000/getSettings/test': return json({ typeInstance: 'v3', incomingWebhook: 'yes', webhookUrl: '' })
      case 'POST /waInstance3100000000/checkAccount/test': return json({ exist: true, chatId })
      case 'POST /waInstance3100000000/sendMessage/test': return json({ idMessage: 'sent-id' })
      case 'GET /waInstance3100000000/receiveNotification/test?receiveTimeout=25':
        if (posts.length < 2 || acknowledgements >= 2) return res.writeHead(204).end()
        return json({ receiptId: 42, body: {
          typeWebhook: 'incomingMessageReceived', instanceData: { idInstance: 3100000000, typeInstance: 'v3' },
          idMessage: 'reply-id', timestamp: 1798500000, senderData: { chatId },
          messageData: { typeMessage: 'quotedMessage', extendedTextMessageData: { text: 'Точный ответ' } },
        } })
      case 'DELETE /waInstance3100000000/deleteNotification/test/42':
        if (++acknowledgements === 1) return res.writeHead(503).end()
        return json({ result: true })
      default:
        unexpected.push(route)
        return res.writeHead(404).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing port')
    await page.addInitScript(origin => {
      const fetch = window.fetch.bind(window)
      window.fetch = (input, init) => {
        const url = new URL(String(input))
        if (url.origin !== 'https://3100.api.green-api.com') throw Error('Unexpected origin')
        return fetch(origin + url.pathname + url.search, init)
      }
    }, 'http://127.0.0.1:' + address.port)
    await page.goto('/')
    await page.getByLabel('idInstance').fill('3100000000')
    await page.getByLabel('apiTokenInstance').fill('test')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Подключиться' }).click()
    await page.getByRole('button', { name: 'Новый чат' }).click()
    const phone = page.getByLabel('Номер телефона')
    await phone.fill('+70000000001')
    await phone.press('Enter')
    const field = page.getByRole('textbox', { name: 'Сообщение' })
    await field.fill('Проверка 👋')
    await field.press('Enter')
    const log = page.getByRole('log')
    await expect(log).toContainText('Проверка 👋')
    await expect.poll(() => acknowledgements).toBe(2)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(log.getByText('Точный ответ')).toHaveCount(1)
    expect(posts).toEqual([
      ['application/json', JSON.stringify({ phoneNumber: 70000000001 })],
      ['application/json', JSON.stringify({ chatId, message: 'Проверка 👋' })],
    ])
    expect(preflights).toEqual(expect.arrayContaining(['POST', 'DELETE']))
    expect(unexpected).toEqual([])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
