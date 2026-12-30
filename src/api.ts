export const messageLimit = 4000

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

export function normalizePhone(input: string) {
  const clean = input.trim().replace(/[\s()-]/g, '')
  const number = clean.replace(/^8(?=\d{10}$)/, '7').replace(/^\+/, '')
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

export function createClient(id: string, token: string, apiUrl: string) {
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
    id,
    disconnect: () => session.abort(),
    async connect() {
      const data = await request('getStateInstance', 'GET')
      if (!record(data)) throw invalid()
      switch (data.stateInstance) {
        case 'authorized': break
        case 'notAuthorized':
        case 'pendingPassword': throw new ApiError('Завершите вход в MAX в консоли GREEN-API.')
        case 'starting': throw new ApiError('Инстанс запускается. Попробуйте через несколько минут.')
        case 'blocked':
        case 'suspended': throw new ApiError('MAX ограничил доступ. Проверьте статус в консоли.')
        default: throw invalid()
      }
      const settings = await request('getSettings', 'GET')
      if (!record(settings)) throw invalid()
      if (settings.typeInstance !== 'v3') throw new ApiError('Нужен тестовый инстанс MAX.')
      if (settings.webhookUrl !== '' || settings.incomingWebhook !== 'yes') {
        throw new ApiError('Для HTTP API нужен пустой webhookUrl и включённые входящие сообщения.')
      }
    },
    async checkAccount(phone: string, signal?: AbortSignal) {
      const data = await request('checkAccount', 'POST', { signal, body: { phoneNumber: Number(phone) } })
      if (!record(data)) throw invalid()
      if (data.status === false) throw new ApiError('Не удалось проверить номер. Проверьте статус инстанса в консоли.')
      if (data.exist === false) throw new ApiError('Аккаунт MAX с этим номером не найден.')
      if (data.exist !== true || typeof data.chatId !== 'string' || !/^\d+$/.test(data.chatId)) throw invalid()
      return data.chatId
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
