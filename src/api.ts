import { instanceTypes, validChatId, type Contact, type Provider } from './providers'

export class ApiError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message)
  }
}

export function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Не удалось выполнить запрос. Попробуйте ещё раз.'
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function normalizePhone(input: string, provider: Provider = 'MAX') {
  const clean = input.trim().replace(/[\s()-]/g, '')
  const local = provider === 'MAX' ? clean.replace(/^8(?=\d{10}$)/, '7') : clean
  const number = local.replace(/^\+/, '')
  if (provider === 'WhatsApp') return /^[1-9]\d{10,15}$/.test(number) ? number : null
  if (provider === 'Telegram') return /^[1-9]\d{6,14}$/.test(number) ? number : null
  return /^(7\d{10}|375\d{9})$/.test(number) ? number : null
}

export function suggestedUrl(id: string) {
  return /^\d{4}/.test(id) ? `https://${id.slice(0, 4)}.api.green-api.com` : ''
}

function httpError(status: number, method: string) {
  if (status === 403 && method === 'sendMessage') return new ApiError('Отправка запрещена. Проверьте доступ и статус инстанса.')
  if (status === 466) return new ApiError('Достигнут лимит тарифа. Проверьте инстанс в консоли.')
  if (status === 469) return new ApiError('Достигнут лимит проверок номера. Попробуйте позже.')
  if ([401, 403, 404].includes(status)) return new ApiError('Проверьте idInstance, токен и адрес API.')
  if (status === 429) return new ApiError('Слишком много запросов. Попробуйте позже.', true)
  if (status >= 500 || status === 408) return new ApiError('Сервис временно недоступен.', true)
  return new ApiError('GREEN-API отклонил запрос. Проверьте данные и настройки инстанса.')
}

const invalid = () => new ApiError('Получен неожиданный ответ GREEN-API.')

export function createClient(id: string, token: string, apiUrl: string, provider: Provider = 'MAX') {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    throw new ApiError('Введите числовой idInstance из консоли.')
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(token)) throw new ApiError('Введите apiTokenInstance из консоли.')
  if (!/^https:\/\/(?:\d{4}\.)?api\.green-api\.com\/?$/.test(apiUrl)) {
    throw new ApiError('Укажите HTTPS-адрес apiUrl из консоли GREEN-API.')
  }
  const base = `${apiUrl.replace(/\/$/, '')}/waInstance${id}`
  const session = new AbortController()

  async function request(
    method: string, verb: 'GET' | 'POST' | 'DELETE',
    { body, suffix = '', signal }: { body?: object; suffix?: string; signal?: AbortSignal } = {},
  ): Promise<unknown> {
    const signals = [session.signal, AbortSignal.timeout(method === 'receiveNotification' ? 35000 : 20000)]
    if (signal) signals.push(signal)
    let raw: string
    try {
      const response = await fetch(`${base}/${method}/${token}${suffix}`, {
        method: verb, signal: AbortSignal.any(signals), cache: 'no-store',
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      })
      if (!response.ok) throw httpError(response.status, method)
      raw = await response.text()
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('Нет ответа. Проверьте сеть и адрес API.', true)
    }
    try {
      return raw.trim() ? JSON.parse(raw) : null
    } catch {
      throw invalid()
    }
  }

  return {
    id, provider,
    closed: () => session.signal.aborted,
    disconnect: () => session.abort(),
    async connect() {
      const data = await request('getStateInstance', 'GET')
      if (!record(data)) throw invalid()
      switch (data.stateInstance) {
        case 'authorized': break
        case 'notAuthorized':
        case 'pendingPassword': throw new ApiError(`Завершите вход в ${provider} в консоли GREEN-API.`)
        case 'starting': throw new ApiError('Инстанс запускается. Попробуйте через несколько минут.')
        case 'blocked':
        case 'suspended': throw new ApiError(`Доступ к ${provider} ограничен. Проверьте статус в консоли.`)
        default: throw invalid()
      }
      const settings = await request('getSettings', 'GET')
      if (!record(settings)) throw invalid()
      // The WhatsApp GetSettings example omits typeInstance. Require its account fields and address.
      const legacyWhatsApp = provider === 'WhatsApp' && settings.typeInstance === undefined &&
        typeof settings.typeAccount === 'string' && typeof settings.countryInstance === 'string' &&
        typeof settings.wid === 'string' && /^\d+@(?:c\.us|lid)$/.test(settings.wid)
      if (!legacyWhatsApp && settings.typeInstance !== instanceTypes[provider]) {
        throw new ApiError('Инстанс относится к другому мессенджеру. Проверьте выбор.')
      }
      if (settings.webhookUrl !== '' || settings.incomingWebhook !== 'yes') {
        throw new ApiError('Для HTTP API нужен пустой webhookUrl и включённые входящие сообщения.')
      }
    },
    async directory(signal: AbortSignal): Promise<Contact[]> {
      const data = await request('getChats', 'GET', { signal })
      if (!Array.isArray(data)) throw invalid()
      const contacts: Contact[] = []
      for (const entry of data) {
        if (!record(entry) || (entry.type && entry.type !== 'user')) continue
        const wa = provider === 'WhatsApp'
        const raw = wa ? entry.id : entry.chatId
        if (typeof raw !== 'string') continue
        const original = wa && /^\d+$/.test(raw) ? raw + '@c.us' : raw
        if (!validChatId(provider, original) || original.endsWith('@g.us')) continue
        const id = wa && typeof entry.newChatId === 'string' && /^\d+@lid$/.test(entry.newChatId)
          ? entry.newChatId : original
        if (id.startsWith('-')) continue
        const phone = wa ? raw.match(/^(\d+)(?:@c\.us)?$/)?.[1] :
          entry.phoneNumber && /^\d+$/.test(String(entry.phoneNumber)) ? String(entry.phoneNumber) : undefined
        const previousIds = wa && raw !== id && /^\d+@lid$/.test(raw) ? [raw] : undefined
        contacts.push({ id, phone, previousIds, name: typeof entry.name === 'string' ? entry.name : undefined })
      }
      return contacts
    },
    async checkAccount(phone: string, signal?: AbortSignal) {
      const wa = provider === 'WhatsApp'
      const data = wa ? await request('checkWhatsapp', 'POST', { signal, body: { chatId: phone + '@c.us' } })
        : await request('checkAccount', 'POST', { signal, body: { phoneNumber: Number(phone) } })
      if (!record(data)) throw invalid()
      if (data.status === false) throw new ApiError('Не удалось проверить номер. Проверьте статус инстанса в консоли.')
      const exists = wa ? data.existsWhatsapp ?? data.exist : data.exist
      if (exists === false) throw new ApiError(`Аккаунт ${provider} с этим номером не найден.`)
      const chatId = data.chatId
      if (exists !== true || !validChatId(provider, chatId) || chatId.startsWith('-') || chatId.endsWith('@g.us')) {
        throw invalid()
      }
      return chatId
    },
    async send(chatId: string, message: string) {
      const data = await request('sendMessage', 'POST', { body: { chatId, message } })
      if (!record(data) || typeof data.idMessage !== 'string' || !data.idMessage) throw invalid()
      return data.idMessage
    },
    receive: (signal: AbortSignal) =>
      request('receiveNotification', 'GET', { suffix: '?receiveTimeout=25', signal }),
    async acknowledge(receipt: number, signal: AbortSignal) {
      const data = await request('deleteNotification', 'DELETE', { suffix: `/${receipt}`, signal })
      if (!record(data) || data.result !== true) throw new ApiError('Не удалось подтвердить уведомление.', true)
    },
  }
}

export type Client = ReturnType<typeof createClient>
