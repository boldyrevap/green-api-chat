import { useId } from 'react'
import type { Provider } from './providers'

function MaxMark({ size }: { size: number }) {
  const gradient = useId()
  return <svg width={size} height={size} viewBox="0 0 80 80" aria-hidden="true">
    <defs>
      <linearGradient id={gradient} x1="0" y1=".75" x2="1" y2=".3">
        <stop stopColor="#10cfff" /><stop offset=".48" stopColor="#1463ff" /><stop offset="1" stopColor="#8319ec" />
      </linearGradient>
    </defs>
    <path fill={`url(#${gradient})`} fillRule="evenodd"
      d="M40 3C19 3 3 19 3 40c0 10 4 17 4 29 0 7 6 9 12 5 5-3 6-2 10-1C53 81 77 63 77 40 77 19 61 3 40 3Zm0 18a19 19 0 0 1 0 38c-4 0-7-2-9-1l-4 2q-2 1-2-1l-3-12C18 34 27 21 40 21Z" />
  </svg>
}

export function Brand({ provider, size = 20 }: { provider: Provider; size?: number }) {
  if (provider === 'MAX') return <MaxMark size={size} />
  const telegram = provider === 'Telegram'
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="16" fill={telegram ? '#209cde' : '#16be60'} />
    {telegram ? <path fill="white" d="M5 15 24 7q2-1 1.6 1.5l-3 16q-.3 1.6-2 .6l-7-5.3q-1-.8 0-1.6l7-7-10 6.7-5.4-1.5Q3.5 16 5 15Z"/> :
      <>
        <path stroke="white" strokeWidth="2" fill="none" d="M7.5 21A10.4 10.4 0 1 1 12 25.5L6 27Z"/>
        <path fill="white" d="M12 10q-3 1-2 4c1 4 6 8 10 8q2 0 3-3l-4-2-2 2q-3-1-4-4l1.5-2-1.5-3Z"/>
      </>}
  </svg>
}

export function ProviderPicker({ options, value, change }: {
  options: Provider[]; value: Provider; change: (provider: Provider) => void
}) {
  return <div className="picker" role="group" aria-label="Мессенджер">
    {options.map(provider => <button key={provider} type="button" aria-pressed={value === provider}
      onClick={() => change(provider)}><Brand provider={provider} size={18} />{provider}</button>)}
  </div>
}
