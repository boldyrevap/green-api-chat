import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { errorText, normalizePhone, type Client } from './api'
import { Icon } from './Icon'
import styles from './Messenger.module.css'

export function NewChat({ api, close, open }: {
  api: Client; close: () => void; open: (id: string, phone: string) => void
}) {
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
    const phone = normalizePhone(String(new FormData(event.currentTarget).get('phone')))
    if (!phone) return setError('Введите полный номер с кодом +7 или +375.')
    setBusy(true)
    setError('')
    const controller = new AbortController()
    lookup.current = controller
    try {
      const chatId = await api.checkAccount(phone, controller.signal)
      if (!controller.signal.aborted) open(chatId, phone)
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
      <label>Номер телефона
        <span className="field"><Icon name="phone" size={20} />
          <input name="phone" type="tel" autoComplete="off" placeholder="+7 или +375" required readOnly={busy}
            onChange={() => setError('')} />
        </span>
      </label>
      {error && <div role="alert">{error}</div>}
      <button className="primary" disabled={busy}>{busy ? 'Ищем в MAX…' : 'Создать чат'}</button>
    </form>
  </dialog>
}
