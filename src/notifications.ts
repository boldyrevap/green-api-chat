import { ApiError, errorText, record, type Client } from './api'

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
  'locationMessage', 'contactMessage', 'reactionMessage', 'pollMessage',
])

function unsupported(): never {
  throw new ApiError('Неизвестный формат. Уведомление оставлено в очереди.')
}

// null means a recognized event intentionally filtered out of the text-only UI.
export function parseEvent(body: unknown, instanceId: string): Message | null {
  if (!record(body) || typeof body.typeWebhook !== 'string') return unsupported()
  if (body.instanceData !== undefined &&
      (!record(body.instanceData) || String(body.instanceData.idInstance) !== instanceId)) return unsupported()
  if (serviceEvents.has(body.typeWebhook)) return null
  if (body.typeWebhook !== 'incomingMessageReceived') return unsupported()

  const { senderData: sender, messageData: data, timestamp, idMessage } = body
  if (!record(sender) || !record(data) || typeof data.typeMessage !== 'string') return unsupported()
  if (nonText.has(data.typeMessage)) return null
  let text: unknown
  if (data.typeMessage === 'textMessage' && record(data.textMessageData)) {
    text = data.textMessageData.textMessage
  } else if (data.typeMessage === 'extendedTextMessage' && record(data.extendedTextMessageData)) {
    text = data.extendedTextMessageData.text
  }
  if (typeof text !== 'string' || !text || typeof idMessage !== 'string' || !idMessage ||
      typeof sender.chatId !== 'string' || !/^-?\d+$/.test(sender.chatId) ||
      typeof timestamp !== 'number' || !Number.isFinite(new Date(timestamp * 1000).getTime())) return unsupported()

  const name = sender.chatName || sender.senderContactName || sender.senderName
  return {
    id: idMessage, chatId: sender.chatId, time: timestamp * 1000, outgoing: false,
    name: typeof name === 'string' ? name : undefined, text,
  }
}

export function startPolling(
  api: Pick<Client, 'id' | 'receive' | 'acknowledge'>,
  accept: (message: Message) => void,
  report: (status: string) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  let failures = 0
  // Defer the first request so StrictMode can cancel its probe mount.
  let timer = setTimeout(poll, 0)
  async function poll() {
    try {
      const item = await api.receive(signal)
      if (signal.aborted) return
      if (item !== null) {
        if (!record(item) || typeof item.receiptId !== 'number' ||
            !Number.isSafeInteger(item.receiptId) || item.receiptId < 0) return unsupported()
        const message = parseEvent(item.body, api.id)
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
