import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { errorText, normalizePhone, type Client } from './api'
import { ProviderPicker } from './Brand'
import type { Provider } from './providers'
import { Icon } from './Icon'
import styles from './Messenger.module.css'

export function NewChat({ clients, initial, close, open }: {
  clients: Client[]; initial?: Provider; close: () => void; open: (provider: Provider, id: string, phone: string) => void
}) {
  const [provider, setProvider] = useState(initial ?? clients[0]!.provider)
  const api = clients.find(c => c.provider === provider)!
  const dialog = useRef<HTMLDialogElement>(null)
  const lookup = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector('input')?.focus()
    return () => {
      lookup.current?.abort()
      element.close()
    }
  }, [])

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const phone = normalizePhone(String(new FormData(event.currentTarget).get('phone')), provider)
    if (!phone) return setError(provider === 'MAX' ? 'Введите полный номер с кодом +7 или +375.' : 'Введите полный номер с кодом страны.')
    setBusy(true)
    setError('')
    const controller = new AbortController()
    lookup.current = controller
    try {
      const chatId = await api.checkAccount(phone, controller.signal)
      if (!controller.signal.aborted) open(provider, chatId, phone)
    } catch (reason) {
      if (controller.signal.aborted) return
      setError(errorText(reason))
      setBusy(false)
    }
  }

  return <dialog className={styles.dialog} ref={dialog} onCancel={close} aria-labelledby="new-chat">
    <form onSubmit={submit} noValidate>
      <header>
        <h2 id="new-chat">Новый чат</h2>
        <button type="button" aria-label="Закрыть" onClick={close}><Icon name="close" /></button>
      </header>
      {clients.length > 1 ? <fieldset disabled={busy}>
        <ProviderPicker options={clients.map(c => c.provider)} value={provider}
          change={p => { setError(''); setProvider(p) }} />
      </fieldset> : <strong>{provider}</strong>}
      <label>Номер телефона
        <span className="field"><Icon name="phone" size={20} />
          <input name="phone" type="tel" autoComplete="off" placeholder={provider === 'MAX' ? '+7 или +375' : 'С кодом страны'} required readOnly={busy}
            onChange={() => setError('')} />
        </span>
      </label>
      {error && <div role="alert">{error}</div>}
      <button className="primary" disabled={busy}>{busy ? `Ищем в ${provider}…` : 'Создать чат'}</button>
    </form>
  </dialog>
}
