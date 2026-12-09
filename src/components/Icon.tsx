import type { ReactNode } from 'react' // Gemensamma ikoner för gränssnittet

export type IconName =
  | 'arrow' | 'book' | 'calendar' | 'cards' | 'check' | 'chevron' | 'clock' | 'file' | 'folder'
  | 'eye' | 'grid' | 'map' | 'more' | 'pause' | 'play' | 'plus' | 'quiz' | 'search' | 'settings'
  | 'sparkle' | 'stop' | 'trash' | 'upload' | 'user' | 'panelLeft' | 'panelRight'

const paths: Record<IconName, ReactNode> = {
  arrow: <path d="m15 18-6-6 6-6" />,
  eye: <>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </>,
  book: <>
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
  </>,
  calendar: <>
    <path d="M8 2v4M16 2v4M3 10h18" />
    <rect x="3" y="4" width="18" height="18" rx="2" />
  </>,
  cards: <>
    <rect x="3" y="5" width="15" height="15" rx="2" />
    <path d="m7 5 1-2h11a2 2 0 0 1 2 2v11l-3 1" />
  </>,
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  clock: <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </>,
  file: <>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
    <path d="M14 2v6h6" />
  </>,
  folder: <path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  grid: <>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </>,
  map: <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 9V3M9.4 10.5 4 7M9.4 13.5 4 17M14.6 10.5 20 7M14.6 13.5 20 17" />
  </>,
  more: <>
    <circle cx="5" cy="12" r="1" fill="currentColor" />
    <circle cx="12" cy="12" r="1" fill="currentColor" />
    <circle cx="19" cy="12" r="1" fill="currentColor" />
  </>,
  pause: <>
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </>,
  play: <path d="M7 4.5v15l12-7.5-12-7.5Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  quiz: <>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.7 9a2.5 2.5 0 1 1 4.4 1.7c-1.3 1.2-2.1 1.3-2.1 3.3M12 18h.01" />
  </>,
  search: <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4" />
  </>,
  settings: <>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
  </>,
  sparkle: <path d="m12 3 1.3 4.7L18 9l-4.7 1.3L12 15l-1.3-4.7L6 9l4.7-1.3L12 3ZM5 16l.7 2.3L8 19l-2.3.7L5 22l-.7-2.3L2 19l2.3-.7L5 16ZM19 14l.6 1.4L21 16l-1.4.6L19 18l-.6-1.4L17 16l1.4-.6L19 14Z" />,
  stop: <rect x="5" y="5" width="14" height="14" rx="2" />,
  trash: <>
    <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6h16Z" />
  </>,
  upload: <>
    <path d="M12 3v12M7 8l5-5 5 5" />
    <path d="M5 14v6h14v-6" />
  </>,
  user: <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 22a8 8 0 0 1 16 0" />
  </>,
  panelLeft: <>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M8 4v16" />
  </>,
  panelRight: <>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M16 4v16" />
  </>,
}

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) { // Väljer ikon efter namn
  return (
    <svg aria-hidden="true" className="icon" fill="none" height={size} viewBox="0 0 24 24" width={size}>
      {paths[name]}
    </svg>
  )
}
