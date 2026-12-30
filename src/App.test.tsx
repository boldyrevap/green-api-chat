// @vitest-environment jsdom
import { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { App } from './App'

it('starts exactly one long poll under StrictMode and clears the session on logout', async () => {
  const mock = vi.fn().mockResolvedValueOnce(Response.json({ stateInstance: 'authorized' }))
    .mockResolvedValueOnce(Response.json({ typeInstance: 'v3', incomingWebhook: 'yes', webhookUrl: '' }))
    .mockImplementation(() => new Promise(() => {}))
  vi.stubGlobal('fetch', mock)
  render(<StrictMode><App /></StrictMode>)
  const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fill('idInstance', '3100000000')
  fill('apiTokenInstance', 'test-only')
  fireEvent.click(screen.getByRole('checkbox'))
  await act(async () => fireEvent.click(screen.getByText('Подключиться')))
  const receives = () => mock.mock.calls.filter(([url]) => url.includes('/receiveNotification/'))
  await waitFor(() => expect(receives()).toHaveLength(1))
  const signal = receives()[0]?.[1].signal
  expect(signal.aborted).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Отключиться' }))
  expect(signal.aborted).toBe(true)
  expect((screen.getByLabelText('apiTokenInstance') as HTMLInputElement).value).toBe('')
  expect(receives()).toHaveLength(1)
})
