import { expect, test } from '@playwright/test'
const providers = ['MAX', 'WhatsApp', 'Telegram'] as const
type Provider = typeof providers[number]
const instanceTypes = { MAX: 'v3', WhatsApp: 'whatsapp', Telegram: 'telegram' }

test('three independent accounts, overlapping IDs, filters, drafts, routing and selective logout', async ({ page, isMobile }, info) => {
  const ids = { MAX: '3100000000', WhatsApp: '1100000000', Telegram: '5100000000' }
  const names = { MAX: 'Мира Волкова', WhatsApp: 'Павел Рощин', Telegram: 'Алиса Миронова' }
  const contacts = { MAX: 'Глеб Ким', WhatsApp: 'Анна Орлова', Telegram: 'Соня Лебедева' }
  const text = { MAX: 'Получилось найти студию?', WhatsApp: 'Заеду за кофе ☕', Telegram: 'Я забрала камеру 📷' }
  const sent: string[] = []
  const pending = new Set<string>()
  const deleted: string[] = []
  let followUp = false
  let offline = false
  const now = new Date(2026, 11, 30, 11, 30).getTime()
  const chatId = (p: Provider) => p === 'WhatsApp' ? '123@lid' : '101'
  // All three connection logos must be available even without a separate image request.
  await page.route('**/mark.svg', route => route.abort())
  await page.route('https://*.green-api.com/**', async route => {
    const req = route.request()
    const [, instance, method, token] = new URL(req.url()).pathname.split('/')
    const p = providers.find(p => 'waInstance' + ids[p] === instance)!
    expect(token).toBe('test-' + p)
    const reply = (json: unknown) => route.fulfill({ json })
    const contact = (id: string, name: string) => p === 'WhatsApp'
      ? { id, name, type: 'user' } : { chatId: id, name, type: 'user' }
    switch (method) {
      case 'getStateInstance': return reply({ stateInstance: 'authorized' })
      case 'getSettings': return reply({
        incomingWebhook: 'yes', webhookUrl: '',
        ...(p === 'WhatsApp' ? { wid: '70000000001@c.us', typeAccount: 'personal', countryInstance: 'ru' }
          : { typeInstance: instanceTypes[p] }),
      })
      case 'getChats': return reply([contact(chatId(p), names[p]), contact(p === 'WhatsApp' ? '456@lid' : '102', contacts[p])])
      case 'receiveNotification': {
        if (p === 'Telegram' && offline) return route.fulfill({ status: 503 })
        return reply(pending.has(p) ? {
          receiptId: followUp ? 2 : 1, body: {
            typeWebhook: 'incomingMessageReceived',
            instanceData: { idInstance: Number(ids[p]), typeInstance: instanceTypes[p] },
            timestamp: followUp ? now / 1000 + 60 : now / 1000 - providers.indexOf(p) * 300,
            idMessage: followUp ? 'reply' : 'same-id',
            senderData: { chatId: chatId(p), chatName: names[p] },
            messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: followUp ? 'Да! Я уже у входа. На какой адрес вызывать такси после съёмки?' : text[p] } },
          },
        } : null)
      }
      case 'deleteNotification':
        pending.delete(p)
        deleted.push(p)
        return reply({ result: true })
      case 'sendMessage':
        expect(req.postDataJSON().chatId).toBe(chatId(p))
        sent.push(p)
        return reply({ idMessage: 'out-' + sent.length })
      default: throw new Error('Unexpected request')
    }
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const row = (p: Provider) => page.getByRole('button', { name: new RegExp(names[p]) })
  const back = async () => { if (isMobile) await button('К чатам').click() }
  const capture = async (screen: string) => {
    if (!process.env.CAPTURE) return
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all([...document.images].map(image => image.decode()))
    })
    await page.screenshot({ path: `docs/${info.project.name}-${screen}.png`, animations: 'disabled' })
  }
  await page.clock.setFixedTime(now)
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  for (const p of providers) {
    if (p !== 'MAX') {
      await button('Подключения').click()
      await button('Подключить мессенджер').click()
    }
    await expect(page.getByRole('heading', { name: 'Вход в ' + p })).toBeVisible()
    await page.getByLabel('idInstance').fill(ids[p])
    await page.getByLabel('apiTokenInstance').fill('test-' + p)
    await page.getByRole('checkbox').check()
    await button('Подключиться').click()
    await expect(row(p)).toBeVisible()
    await expect(page.getByText(contacts[p], { exact: false })).toBeVisible()
  }
  for (const p of [...providers].reverse()) {
    pending.add(p)
    await expect.poll(() => deleted.includes(p)).toBe(true)
  }
  const field = page.getByRole('textbox', { name: 'Сообщение' })
  const log = page.getByRole('log')
  await row('MAX').click()
  await field.fill('Да, на третьем этаже. Встречаемся в холле?')
  await field.press('Enter')
  await expect(log).toContainText('третьем этаже')
  followUp = true
  pending.add('MAX')
  await expect(log).toContainText('входа')
  await page.clock.setFixedTime(now + 120000)
  await field.fill('До набережной, оттуда пойдём пешком.')
  await field.press('Enter')
  await expect(log).toContainText('набережной')
  await field.fill('Буду через десять минут!')
  if (!isMobile) await capture('unified')
  await back()
  if (isMobile) await capture('unified')
  for (const p of providers) {
    await button(p).click()
    for (const other of providers) await expect(row(other)).toHaveCount(Number(other === p))
    await row(p).click()
    await expect(log).toContainText(text[p])
    await expect(field).toHaveValue(p === 'MAX' ? 'Буду через десять минут!' : '')
    if (p !== 'MAX') await field.fill('До встречи!')
    await field.press('Enter')
    await expect(field).toHaveValue('')
    await back()
  }
  expect(sent).toEqual(['MAX', 'MAX', ...providers])
  await button('Все').click()
  await button('Подключения').click()
  await expect(page.getByRole('button', { name: 'Отключить MAX' })).toBeVisible()
  const logos = page.getByRole('dialog').locator('svg[width="34"]')
  await expect(logos).toHaveCount(3)
  await expect(logos.first()).toBeVisible()
  expect(await logos.first().locator('path').evaluate(path => {
    const id = path.getAttribute('fill')?.slice(5, -1) ?? ''
    return document.getElementById(id)?.localName
  })).toBe('linearGradient')
  await capture('connections')
  await button('Закрыть').click()
  offline = true
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Telegram')
  pending.add('MAX')
  pending.add('WhatsApp')
  await expect.poll(() => pending.size).toBe(0)
  await expect(alert).toContainText('Telegram')
  offline = false
  pending.add('Telegram')
  await expect.poll(() => pending.size, { timeout: 10000 }).toBe(0)
  await expect(alert).toHaveCount(0)
  await button('Подключения').click()
  await button('Отключить WhatsApp').click()
  await expect(row('WhatsApp')).toHaveCount(0)
  await expect(row('MAX')).toBeVisible()
  await expect(row('Telegram')).toBeVisible()
  await button('Отключиться').click()
  await expect(page.getByLabel('idInstance')).toHaveValue('')
})
