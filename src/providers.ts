export const providers = ['MAX', 'WhatsApp', 'Telegram'] as const
export type Provider = typeof providers[number]

export const instanceTypes = { MAX: 'v3', WhatsApp: 'whatsapp', Telegram: 'telegram' }
export const limits = { MAX: 4000, WhatsApp: 20000, Telegram: 4096 }

export function validChatId(provider: Provider, id: unknown): id is string {
  return typeof id === 'string' && (provider === 'WhatsApp'
    ? /^(?:\d+@(?:c\.us|lid)|\d+(?:-\d+)?@g\.us)$/.test(id)
    : /^-?\d+$/.test(id))
}

export type Contact = { id: string; name?: string; phone?: string; previousIds?: string[] }
