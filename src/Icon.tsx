const iconPaths = {
  search: 'M16 16l4 4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  library: 'M4 4h4v16H4zM8 4h4v16H8zM14 5l4-1 3 15-4 1z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  people: 'M12 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM2 20v-1a6.5 6.5 0 0 1 13 0v1M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 4 5v1',
  settings: 'M5 5v14M12 5v14M19 5v14M3 9h4M10 15h4M17 11h4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  bookmark: 'M6 4h12v16l-6-4-6 4z',
  cloud: 'M7 18h11a4 4 0 0 0 0-8h-1a6 6 0 0 0-11.5-1.6A5 5 0 0 0 7 18Z',
  cloudOff: 'M3 3l18 18M6 8a5 5 0 0 0 1 10h10m3.3-.8A4 4 0 0 0 18 10h-1a6 6 0 0 0-8.6-4.3',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z M14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  eyeOff: 'M3 3l18 18M10 6.2c.6-.1 1.3-.2 2-.2 6 0 10 6 10 6s-.8 1.1-2 2.4M16.3 17.1c-1.3.6-2.7.9-4.3.9-6 0-10-6-10-6s1.6-2.3 4.2-4.1',
}

export function Icon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3 : 1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d={iconPaths[name]} />
    </svg>
  )
}
