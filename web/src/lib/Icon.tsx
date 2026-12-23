// Juego de iconos propio de la interfaz: SVG de 20 × 20 con el color del texto (`currentColor`), así
// siguen el tema claro/oscuro y los estados (pulsado, desactivado) sin CSS extra.
// Son decorativos (aria-hidden): el nombre accesible lo pone el texto o el aria-label de quien los usa.

const PATHS = {
  // Barra de formato
  undo: 'M7 4 3 8l4 4M3 8h9a5 5 0 0 1 0 10H9',
  redo: 'm13 4 4 4-4 4M17 8H8a5 5 0 0 0 0 10h3',
  minus: 'M5 10h10',
  plus: 'M5 10h10M10 5v10',
  clear: 'M5 4h10M10 4 7 16M4 16h5M12.5 12.5l5 5M17.5 12.5l-5 5',
  alignLeft: 'M3 4h14M3 8h9M3 12h14M3 16h9',
  alignCenter: 'M3 4h14M6 8h8M3 12h14M6 16h8',
  alignRight: 'M3 4h14M8 8h9M3 12h14M8 16h9',
  alignJustify: 'M3 4h14M3 8h14M3 12h14M3 16h14',
  bulletList: 'M8 5h9M8 10h9M8 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01',
  numberList: 'M9 5h8M9 10h8M9 15h8M3 3.5h1.2v4M3 12.5h2.3L3 16h2.5',
  outdent: 'M3 4h14M10 8h7M10 12h7M3 16h14M6 7l-3 3 3 3',
  indent: 'M3 4h14M10 8h7M10 12h7M3 16h14M3 7l3 3-3 3',
  pageBreak: 'M5 7V3h10v4M5 13v4h10v-4M2.5 10h2M7.5 10h2M12.5 10h2M17 10h.5',
  // Aplicación
  sun: 'M13 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.5 1.5M14.2 14.2l1.5 1.5M15.7 4.3l-1.5 1.5M5.8 14.2l-1.5 1.5',
  moon: 'M16.5 12.5A7 7 0 0 1 7.5 3.5a7 7 0 1 0 9 9Z',
  check: 'm4 10.5 4 4 8-9',
  close: 'm5 5 10 10M15 5 5 15',
  clock: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM10 6v4l3 2',
  warning: 'M10 3 2 16.5h16ZM10 8v4M10 14.5h.01',
  edit: 'm4 16 1-4L13.5 3.5a1.4 1.4 0 0 1 2 0l1 1a1.4 1.4 0 0 1 0 2L8 15ZM12 5l3 3',
  form: 'M5 3h10v14H5ZM8 7h4M8 10h4M8 13h2',
  tools: 'M3 7h14v10H3ZM7 7V4h6v3M3 11h14',
  folder: 'M2.5 5h5l2 2h8v9h-15Z',
  file: 'M5 2.5h7l3 3v12H5ZM12 2.5v3h3',
  database: 'M16 5c0 1.4-2.7 2.5-6 2.5S4 6.4 4 5s2.7-2.5 6-2.5S16 3.6 16 5ZM4 5v10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V5M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5',
  laptop: 'M4 4h12v9H4ZM2 16h16',
  chevronDown: 'm6 8 4 4 4-4',
  chevronRight: 'm8 6 4 4-4 4',
  code: 'm7 6-4 4 4 4M13 6l4 4-4 4',
  split: 'M3 4h14v12H3ZM10 4v12',
  eye: 'M2 10s3-5.5 8-5.5 8 5.5 8 5.5-3 5.5-8 5.5S2 10 2 10ZM12.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  image: 'M3 4h14v12H3ZM3 14l4-4 3 3 3-3 4 4M7.5 7.5h.01',
  tag: 'M3 3h6l8 8-6 6-8-8ZM6.5 6.5h.01',
  table: 'M3 4h14v12H3ZM3 8h14M8 8v8',
  list: 'M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01',
  headerFooter: 'M4 3h12v14H4ZM4 7h12M4 13h12',
  ruler: 'm3 13 10-10 4 4L7 17ZM6 10l1.5 1.5M8.5 7.5 10 9M11 5l1.5 1.5',
  drop: 'M10 3s5 5.2 5 9a5 5 0 0 1-10 0c0-3.800 5-9 5-9Z',
  branch: 'M5 3v14M5 10c0-3 3-3 6-3h5M13 4l3 3-3 3M5 13h11M13 10l3 3-3 3',
  upload: 'M10 13V3M6 7l4-4 4 4M3 13v4h14v-4',
  link: 'M8 12l4-4M9 6l2-2a3.5 3.5 0 015 5l-2 2M11 14l-2 2a3.5 3.5 0 01-5-5l2-2',
  download: 'M10 3v10M6 9l4 4 4-4M3 13v4h14v-4',
  copy: 'M7 7h10v10H7ZM13 7V3H3v10h4',
  dice: 'M4 4h12v12H4ZM7.5 7.5h.01M12.5 7.5h.01M10 10h.01M7.5 12.5h.01M12.5 12.5h.01',
  compare: 'M3 3h6v14H3ZM11 3h6v14h-6Z',
  arrowUp: 'M10 16V4M5 9l5-5 5 5',
  arrowDown: 'M10 4v12M5 11l5 5 5-5',
  chevronLeft: 'm12 6-4 4 4 4',
  user: 'M13.5 6.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM3.5 17c0-3 2.9-5 6.5-5s6.5 2 6.5 5',
  logout: 'M8 3H4v14h4M8 10h9M13.5 6.5 17 10l-3.5 3.5',
  trash: 'M4 6h12M8 6V3.5h4V6M6 6l.7 11h6.6L14 6M8.5 9v5M11.5 9v5',
}

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 20 20"
      width="1.15em"
      height="1.15em"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
