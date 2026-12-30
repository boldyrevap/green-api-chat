import { useState } from 'react'
import type { Client } from './api'
import { Login } from './Login'
import { Messenger } from './Messenger'
import styles from './App.module.css'

export function App() {
  const [clients, setClients] = useState<Client[]>([])
  function connect(api: Client) {
    setClients(current => [...current, api])
  }
  if (!clients.length) return <main className={styles.login}>
    <Login clients={clients} onConnect={connect} />
  </main>
  return <Messenger clients={clients} onConnect={connect} onDisconnect={api => {
    for (const client of clients) if (!api || client === api) client.disconnect()
    setClients(api ? clients.filter(c => c !== api) : [])
  }} />
}
