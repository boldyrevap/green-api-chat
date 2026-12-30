import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { createClient, errorText, suggestedUrl, type Client } from './api'
import { providers, type Provider } from './providers'
import { ProviderPicker, Brand } from './Brand'
import { Icon } from './Icon'
import styles from './App.module.css'

export function Login({ onConnect, clients, close }: {
  onConnect: (client: Client) => void; clients: Client[]; close?: () => void
}) {
  const available = providers.filter(p => !clients.some(c => c.provider === p))
  const [provider, setProvider] = useState<Provider>(available[0]!)
  const [id, setId] = useState('')
  const [customHost, setCustomHost] = useState('')
  const host = customHost || suggestedUrl(id.trim())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<Client | null>(null)
  useEffect(() => () => {
    pending.current?.disconnect()
    pending.current = null
  }, [])

  async function connect(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      if (clients.some(c => c.id === id.trim())) {
        setError('Этот инстанс уже подключён.')
        setBusy(false)
        return
      }
      const client = createClient(id.trim(), String(form.get('token')).trim(), host.trim(), provider)
      pending.current = client
      await client.connect()
      if (pending.current !== client) return
      pending.current = null
      onConnect(client)
    } catch (reason) {
      pending.current = null
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return <form className={styles.card} onSubmit={connect} autoComplete="off">
      {close && <button className={styles.cancel} type="button" aria-label="Закрыть" onClick={close}><Icon name="close" /></button>}
      <Brand provider={provider} size={60} />
      <h1>Вход в {provider}</h1>
      <p>Введите данные из <a href="https://console.green-api.com/" target="_blank" rel="noreferrer">консоли GREEN-API</a></p>
      <fieldset disabled={busy}>
        {available.length > 1 && <ProviderPicker options={available} value={provider}
          change={value => { setProvider(value); setError('') }} />}
        <label>idInstance
          <span className="field"><Icon name="hash" size={20} />
            <input required inputMode="numeric" placeholder="Номер инстанса" value={id}
              onChange={e => setId(e.target.value)} />
          </span>
        </label>
        <label>apiTokenInstance
          <span className="field"><Icon name="key" size={20} />
            <input required name="token" type="password" autoComplete="off" placeholder="Ключ доступа" />
          </span>
        </label>
        <details>
          <summary>Адрес API <Icon name="down" size={16} /></summary>
          <label>apiUrl
            <span className="field">
              <input value={customHost} onChange={e => setCustomHost(e.target.value)} placeholder={suggestedUrl(id.trim()) || 'Адрес из консоли'} />
            </span>
          </label>
          <small>Сверьте адрес с карточкой инстанса.</small>
        </details>
        <label className={styles.consent}>
          <input required type="checkbox" />
          <span>Это тестовый инстанс. Разрешаю удалять обработанные уведомления из очереди.</span>
        </label>
      </fieldset>
      {error && <div role="alert">{error}</div>}
      <button className="primary" disabled={busy}>{busy ? 'Проверяем подключение…' : 'Подключиться'}</button>
    </form>
}
