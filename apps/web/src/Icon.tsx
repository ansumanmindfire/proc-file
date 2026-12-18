const shapes = {
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  download: 'M12 3v13m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  retry: 'M3 4v6h6m-6 0a9 9 0 1 1 2 8',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 3c-.8.4-1 1-1 2m0 3v.1',
  close: 'm6 6 12 12M6 18 18 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  filter: 'M3 5h18M6 12h12M10 19h4',
  chevron: 'm6 9 6 6 6-6',
  pending: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',
  processing: 'M21 12a9 9 0 1 1-9-9',
  completed: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8 12l3 3 5-6',
  failed: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 7v6m0 4v.1',
  tray: 'M3 13h5l2 3h4l2-3h5M3 13l4-9h10l4 9v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  pdf: 'M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6m-6 4h4',
  image: 'M3 3h18v18H3zM3 17l5-5 4 4 4-5 5 6M11 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0Z',
}

export function Icon({ name, size = 17 }: { name: keyof typeof shapes; size?: number }) {
  return (
    <svg aria-hidden="true" className={name === 'processing' ? 'spin' : undefined}
      viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={shapes[name]} />
    </svg>
  )
}
