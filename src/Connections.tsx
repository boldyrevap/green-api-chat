import { useEffect, useRef, useState } from 'react'
import { Brand } from './Brand'
import { Icon } from './Icon'
import { Login } from './Login'
import type { Client } from './api'
import { providers } from './providers'
import styles from './Messenger.module.css'

export function Connections({ clients, connect, disconnect, close }: {
  clients: Client[]; connect: (client: Client) => void; disconnect: (client: Client) => void; close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    const element = modal.current!
    element.showModal()
    return () => element.close()
  }, [])

  return <dialog ref={modal} onCancel={close} className={adding ? styles.add : styles.dialog} aria-label="Подключения">
    {adding ? <Login clients={clients} close={close} onConnect={connect} /> : <>
      <header>
        <h2>Подключения</h2>
        <button aria-label="Закрыть" onClick={close}><Icon name="close" /></button>
      </header>
      {clients.map(api => <div key={api.id} className={styles.account}>
        <Brand provider={api.provider} size={34} />
        <div><strong>{api.provider}</strong><br /><small>Инстанс {api.id}</small></div>
        <button aria-label={`Отключить ${api.provider}`} title="Отключить и очистить чаты"
          onClick={() => disconnect(api)}><Icon name="exit" /></button>
      </div>)}
      {clients.length < providers.length && <button className="primary" onClick={() => setAdding(true)}>
        Подключить мессенджер
      </button>}
    </>}
  </dialog>
}
