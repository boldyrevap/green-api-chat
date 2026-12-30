import { expect, test, type Page } from '@playwright/test'

function incoming(receiptId: number, chatId: string, chatName: string, textMessage: string, minutes = 0, now = Date.now()) {
  return {
    receiptId,
    body: {
      typeWebhook: 'incomingMessageReceived',
      instanceData: { idInstance: 3100000000, typeInstance: 'v3' },
      timestamp: Math.floor(now / 1000) - 60 * minutes,
      idMessage: String(receiptId),
      senderData: { chatId, chatName },
      messageData: { typeMessage: 'textMessage', textMessageData: { textMessage } },
    },
  }
}

async function setup(page: Page) {
  const server = {
    queue: [] as ReturnType<typeof incoming>[],
    sent: [] as { chatId: string; message: string }[],
    deleted: [] as number[], receives: 0,
    holdSend: undefined as Promise<void> | undefined,
    failSend: false, failReceive: false, lookups: 0,
  }
  await page.route('https://*.green-api.com/**', async route => {
    const req = route.request()
    const [, instance, method, token, receipt] = new URL(req.url()).pathname.split('/')
    const reply = (json: unknown) => route.fulfill({ json })
    if (instance !== 'waInstance3100000000' || token !== 'synthetic') return route.fulfill({ status: 403 })
    switch (method) {
      case 'getStateInstance': return reply({ stateInstance: 'authorized' })
      case 'getSettings': return reply({ typeInstance: 'v3', incomingWebhook: 'yes', webhookUrl: '' })
      case 'getChats': return reply([])
      case 'checkAccount':
        server.lookups++
        expect(req.postDataJSON()).toEqual({ phoneNumber: 70000000001 })
        return reply({ exist: true, chatId: '101' })
      case 'sendMessage':
        server.sent.push(req.postDataJSON())
        if (server.holdSend) await server.holdSend
        if (server.failSend) return route.abort()
        return reply({ idMessage: 'sent-' + server.sent.length })
      case 'receiveNotification':
        server.receives++
        if (server.failReceive) {
          server.failReceive = false
          return route.abort()
        }
        return reply(server.queue[0] ?? null)
      case 'deleteNotification':
        expect(req.method()).toBe('DELETE')
        expect(Number(receipt)).toBe(server.queue[0]?.receiptId)
        server.deleted.push(Number(receipt))
        server.queue.shift()
        return reply({ result: true })
      default: throw new Error('Unexpected API method')
    }
  })
  await page.goto('/')
  await page.evaluate(() => document.fonts.ready)
  return server
}

async function login(page: Page, token = 'synthetic') {
  await page.getByLabel('idInstance').fill('3100000000')
  await page.getByLabel('apiTokenInstance').fill(token)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Подключиться' }).click()
}

async function create(page: Page, validate = false) {
  await page.getByRole('button', { name: 'Новый чат' }).click()
  const phone = page.getByLabel('Номер телефона')
  if (validate) {
    for (const value of ['', '+7abc']) {
      await phone.fill(value)
      await page.getByText('Создать чат', { exact: true }).click()
      await expect(page.getByRole('alert')).toContainText('полный номер')
    }
  }
  await phone.fill('8 (000) 000-00-01')
  await phone.press('Enter')
  await expect(page.getByText('Напишите первое сообщение')).toBeVisible()
}

async function back(page: Page, mobile: boolean) {
  if (mobile) await page.getByRole('button', { name: 'К чатам' }).click()
}

test('credentials, lookup, multiline send, routing, deduplication, XSS and logout', async ({ page, isMobile }) => {
  const server = await setup(page)
  await page.getByText('Адрес API').click()
  const host = page.getByLabel('apiUrl')
  await host.fill('https://3100.api.green-api.com.invalid')
  await login(page)
  await expect(page.getByRole('alert')).toContainText('HTTPS')
  await host.fill('https://3100.api.green-api.com')
  await login(page, 'invalid')
  await expect(page.getByRole('alert')).toContainText('Проверьте')
  await login(page)
  await create(page, true)
  expect(server.lookups).toBe(1)
  const field = page.getByRole('textbox', { name: 'Сообщение' })
  const log = page.getByRole('log')
  await expect(page.getByRole('button', { name: 'Отправить' })).toBeDisabled()
  await field.fill('   ')
  await field.press('Enter')
  await field.fill('Привет 👋')
  await field.press('Shift+Enter')
  await field.pressSequentially('MAX')
  await field.press('Enter')
  await expect(log).toContainText('Привет 👋')
  expect(server.sent).toEqual([{ chatId: '101', message: 'Привет 👋\nMAX' }])
  const payload = '<img src=x onerror=alert(1)><script>alert(2)</script>'
  const item = incoming(1, '101', 'Мира', payload)
  server.queue.push(item, { ...item, receiptId: 2 }, incoming(3, '202', 'Максим', 'Другой диалог'))
  await expect.poll(() => server.deleted).toEqual([1, 2, 3])
  await expect(log.getByText(payload)).toHaveCount(1)
  await expect(log.locator('img, script')).toHaveCount(0)
  await expect(log).not.toContainText('Другой диалог')
  await field.fill('Черновик')
  await back(page, isMobile)
  await page.getByRole('button', { name: /Максим/ }).click()
  await expect(log).toContainText('Другой диалог')
  await back(page, isMobile)
  await page.getByRole('button', { name: /Мира/ }).click()
  await expect(field).toHaveValue('Черновик')
  await back(page, isMobile)
  await page.getByRole('button', { name: 'Отключиться' }).click()
  await expect(page.getByLabel('apiTokenInstance')).toHaveValue('')
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  await login(page)
  await expect(page.getByText('Здесь появятся чаты')).toBeVisible()
})

test('recovers polling but preserves an uncertain send without retry', async ({ page }) => {
  const server = await setup(page)
  await login(page)
  await create(page)
  server.failSend = true
  const field = page.getByRole('textbox', { name: 'Сообщение' })
  await field.fill('Не повторять')
  await field.press('Enter')
  await expect(page.getByText(/Отправка не подтверждена/)).toBeVisible()
  server.failReceive = true
  server.queue.push(incoming(1, '101', 'Мира', 'Сеть восстановлена'))
  await expect(page.getByText(/Повтор через/)).toBeVisible()
  await expect(page.getByRole('log')).toContainText('Сеть восстановлена')
  await expect(field).toHaveValue('Не повторять')
  expect(server.sent).toHaveLength(1)
})

test('wraps long words, enforces the limit and respects reading position', async ({ page }) => {
  const server = await setup(page)
  await login(page)
  await create(page)
  const field = page.getByRole('textbox', { name: 'Сообщение' })
  const send = page.getByRole('button', { name: 'Отправить' })
  const log = page.getByRole('log')
  await field.fill('Я'.repeat(4001))
  await expect(send).toBeDisabled()
  await field.fill('Я'.repeat(4000))
  await send.click()
  await expect(log).toContainText('Я'.repeat(4000))
  await expect.poll(() => log.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await log.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await log.evaluate(el => { el.scrollTop = 0 })
  const jump = page.getByRole('button', { name: 'К последнему сообщению' })
  await expect(jump).toBeVisible()
  server.queue.push(incoming(1, '101', 'Мира', 'Новое сообщение'))
  await expect(log).toContainText('Новое сообщение')
  expect(await log.evaluate(el => el.scrollTop)).toBe(0)
  await jump.click()
  await expect(jump).toBeHidden()
})

test('a second tab waits for exclusive access to the instance', async ({ context, page }) => {
  const first = await setup(page)
  await login(page)
  await expect.poll(() => first.receives).toBeGreaterThan(0)
  const other = await context.newPage()
  const second = await setup(other)
  await login(other)
  await expect(other.getByRole('alert')).toContainText('другой вкладке')
  expect(second.receives).toBe(0)
  await page.getByRole('button', { name: 'Отключиться' }).click()
  second.queue.push(incoming(1, '101', 'Мира', 'Теперь здесь'))
  await expect(other.getByText('Теперь здесь')).toBeVisible()
  await expect(other.getByRole('alert')).toHaveCount(0)
  await other.close()
})

test('synthetic conversation for visual review', async ({ page, isMobile }, info) => {
  const server = await setup(page)
  const capture = async (screen: string) => {
    if (!process.env.CAPTURE) return
    await page.screenshot({ path: `docs/${info.project.name}-${screen}.png`, animations: 'disabled' })
  }
  const baseTime = new Date(2026, 11, 30, 14, 35).getTime()
  await page.clock.setFixedTime(baseTime)
  await capture('login')
  await login(page)
  await create(page)
  server.queue.push(
    incoming(1, '201', 'Илья Миронов', 'Увидимся завтра!', 42, baseTime),
    incoming(2, '202', 'Полина Орлова', 'Спасибо, всё получилось 🙌', 35, baseTime),
    incoming(3, '203', 'Денис Ким', 'Отличная идея', 24, baseTime),
    incoming(4, '204', 'Соня Лебедева', 'Заберу билеты по пути', 18, baseTime),
    incoming(5, '101', 'Мира Волкова', 'Привет! Ты в субботу свободен?', 9, baseTime),
    incoming(6, '101', 'Мира Волкова', 'Давай сходим в планетарий? 🪐', 8, baseTime),
  )
  const log = page.getByRole('log')
  await expect(log).toContainText('планетарий')
  const field = page.getByRole('textbox', { name: 'Сообщение' })
  const send = async (text: string) => {
    await field.fill(text)
    await field.press('Enter')
    await expect(log).toContainText(text)
  }
  await page.clock.setFixedTime(baseTime + 60000)
  await send('Давай! Как раз хотел на выставку про Марс.')
  await send('Во сколько встречаемся?')
  await page.clock.setFixedTime(baseTime + 120000)
  server.queue.push(incoming(7, '101', 'Мира Волкова', 'Сеанс в 15:00. Может, сначала выпьем кофе рядом?', -2, baseTime))
  await expect(log).toContainText('кофе')
  await page.clock.setFixedTime(baseTime + 180000)
  await send('Тогда в два у входа ☕')
  await page.clock.setFixedTime(baseTime + 240000)
  server.queue.push(incoming(8, '101', 'Мира Волкова', 'Договорились! До субботы 💫', -4, baseTime))
  await expect(log).toContainText('Договорились')
  await expect(log.locator('time').last()).toHaveText('14:39')
  await field.fill('До встречи!')
  await capture('chat')
  await back(page, isMobile)
  if (isMobile) await capture('list')
})

test('a late send result stays in its own chat and preserves the other draft', async ({ page, isMobile }) => {
  const server = await setup(page)
  await login(page)
  await create(page)
  server.queue.push(incoming(1, '202', 'Анна', 'Привет'))
  await expect.poll(() => server.deleted).toEqual([1])
  const field = page.getByRole('textbox', { name: 'Сообщение' })
  const log = page.getByRole('log')
  const gate = Promise.withResolvers<void>()
  server.holdSend = gate.promise
  try {
    await field.fill('Первый чат')
    await field.press('Enter')
    await expect.poll(() => server.sent).toEqual([{ chatId: '101', message: 'Первый чат' }])
    await back(page, isMobile)
    await page.getByRole('button', { name: /Анна/ }).click()
    await field.fill('Второй чат')
  } finally {
    gate.resolve()
  }
  await back(page, isMobile)
  const first = page.getByRole('button', { name: /70000000001/ })
  await expect(first).toContainText('Вы: Первый чат')
  await page.getByRole('button', { name: /Анна/ }).click()
  await expect(field).toHaveValue('Второй чат')
  await expect(log).not.toContainText('Первый чат')
  await back(page, isMobile)
  await first.click()
  await expect(log).toContainText('Первый чат')
  await expect(field).toHaveValue('')
})
