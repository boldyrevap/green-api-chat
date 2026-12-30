import { ApiError, errorText, record, type Client } from './api'

import { instanceTypes, validChatId, type Provider } from './providers'

export type Message = {
  id: string
  chatId: string
  text: string
  time: number
  outgoing: boolean
  name?: string
}

const serviceEvents = new Set([
  'outgoingMessageStatus', 'outgoingMessageReceived', 'outgoingAPIMessageReceived',
  'stateInstanceChanged', 'statusInstanceChanged', 'deviceInfo',
])
const nonText = new Set([
  'imageMessage', 'videoMessage', 'documentMessage', 'audioMessage', 'stickerMessage',
  'locationMessage', 'contactMessage', 'reactionMessage', 'pollMessage', 'editedMessage', 'deletedMessage',
])

function unsupported(): never {
  throw new ApiError('Неизвестный формат. Уведомление оставлено в очереди.')
}

// null means a recognized event intentionally filtered out of the text-only UI.
export function parseEvent(body: unknown, instanceId: string, provider: Provider = 'MAX'): Message | null {
  if (!record(body) || typeof body.typeWebhook !== 'string') return unsupported()
  if (!record(body.instanceData)) return unsupported()
  const { idInstance } = body.instanceData
  if (idInstance !== instanceId && !(Number.isSafeInteger(idInstance) && String(idInstance) === instanceId)) return unsupported()
  if (body.instanceData.typeInstance !== instanceTypes[provider]) return unsupported()
  if (serviceEvents.has(body.typeWebhook)) return null
  if (body.typeWebhook !== 'incomingMessageReceived') return unsupported()

  const { senderData: sender, messageData: data, timestamp, idMessage } = body
  if (!record(sender) || !record(data) || typeof data.typeMessage !== 'string') return unsupported()
  if (nonText.has(data.typeMessage)) return null
  let text: unknown
  if (data.typeMessage === 'textMessage' && record(data.textMessageData)) {
    text = data.textMessageData.textMessage
  } else if ((data.typeMessage === 'extendedTextMessage' || data.typeMessage === 'quotedMessage') &&
             record(data.extendedTextMessageData)) {
    text = data.extendedTextMessageData.text
  }
  if (typeof text !== 'string' || !text || typeof idMessage !== 'string' || !idMessage ||
      !validChatId(provider, sender.chatId) ||
      typeof timestamp !== 'number' || !Number.isFinite(new Date(timestamp * 1000).getTime())) return unsupported()

  const name = sender.chatName || sender.senderContactName || sender.senderName
  return {
    id: idMessage, chatId: sender.chatId, time: timestamp * 1000, outgoing: false,
    name: typeof name === 'string' ? name : undefined, text,
  }
}

export function startPolling(
  api: Pick<Client, 'id' | 'provider' | 'receive' | 'acknowledge'>,
  accept: (message: Message) => void,
  report: (status: string) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  let failures = 0
  // Defer the first request so StrictMode can cancel its probe mount.
  let timer = setTimeout(acquire, 0)

  async function acquire() {
    if (typeof window === 'undefined' || !navigator.locks) return poll()
    try {
      await navigator.locks.request(`green-api:${api.id}`, { ifAvailable: true }, lock => {
        if (signal.aborted) return
        if (!lock) {
          report('Чаты открыты в другой вкладке. Для приёма здесь отключитесь там.')
          timer = setTimeout(acquire, 2000)
          return
        }
        report('')
        void poll()
        return new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
      })
    } catch {
      if (!signal.aborted) report('Не удалось начать приём. Проверьте разрешения браузера и переподключитесь.')
    }
  }

  async function poll() {
    try {
      const item = await api.receive(signal)
      if (signal.aborted) return
      if (item !== null) {
        if (!record(item) || typeof item.receiptId !== 'number' ||
            !Number.isSafeInteger(item.receiptId) || item.receiptId < 0) return unsupported()
        const message = parseEvent(item.body, api.id, api.provider)
        if (message) accept(message)
        if (signal.aborted) return
        await api.acknowledge(item.receiptId, signal)
      }
      if (signal.aborted) return
      failures = 0
      report('')
      timer = setTimeout(poll, item === null ? 500 : 150)
    } catch (error) {
      if (signal.aborted) return
      if (!(error instanceof ApiError) || !error.retryable) {
        controller.abort()
        report(`Приём остановлен. ${errorText(error)} Переподключитесь после проверки.`)
        return
      }
      const delay = Math.min(30, 2 ** failures++)
      report(`${errorText(error)} Повтор через ${delay} с.`)
      timer = setTimeout(poll, delay * 1000)
    }
  }
  return () => {
    controller.abort()
    clearTimeout(timer)
  }
}
