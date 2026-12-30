const icons = {
  close: 'M6 6l12 12M6 18 18 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  down: 'M6 9l6 6 6-6',
  exit: 'M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m5-13 5 5-5 5m5-5H9',
  write: 'M11 4H7a4 4 0 0 0-4 4v9a4 4 0 0 0 4 4h9a4 4 0 0 0 4-4v-4M9 15l1-4 8-8q3-1 3 3l-8 8z',
  check: 'M4 13l5 5L20 6',
  send: 'M4 4l17 8-17 8 2-8-2-8Zm2 8h14',
  chat: 'M5 18C-2 9 5 3 12 3s10 4 10 9-5 11-13 8l-6 2zM8 12h.1m3.9 0h.1m3.9 0h.1',
  hash: 'M10 3 6 21m12-18-4 18M4 9h17M3 15h17',
  key: 'M11 14a6 6 0 1 0-1-4L3 17v4h4v-3h3zM16 8h.1',
  phone: 'M4 3h4l2 5-2 3q2 4 6 5l2-2 5 2v4C12 24 0 11 4 3Z',
}

export function Icon({ name, size = 22 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>
}
