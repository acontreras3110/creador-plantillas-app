// Vista DISEÑO: el documento real (iframe) se vuelve EDITABLE.
//
// 🔑 Igual que TipTap en el paso 2, es un editor NO CONTROLADO:
//   - Carga el HTML una vez (srcDoc). El navegador gestiona cursor, selección y deshacer.
//   - Cada cambio (evento `input`) se serializa y se AVISA al padre con onChange(html).
//   - ❌ Si recargáramos el iframe con cada cambio que nosotros mismos emitimos, el cursor
//     saltaría al inicio en cada tecla. Por eso recordamos lo último emitido
//     (`lastEmittedRef`) y SOLO recargamos ante cambios EXTERNOS (código, panel, importar).
//
// 🔑 El aviso al padre va con debounce, así que hay una ventana con texto "solo en el iframe":
//   - flush(): emitirlo YA (antes de un cambio externo, al guardar, al perder el foco, al desmontar).
//   - Iframe "viejo" (llegó un cambio externo y aún no recargó): no se edita ni se serializa.
//
// Edición: `body.contentEditable = 'true'`. Negrita/cursiva/subrayado usan execCommand; el resto
// del formato (tamaño, fuente, color, estilo, listas) es DOM propio (textFormat.ts), y por eso
// deshacer/rehacer usa una pila propia (designHistory.ts) en vez del Ctrl+Z nativo.
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { isBlockSnippet, makeRoomForBlock, UNSAFE_INSERT } from './blockInsert'
import {
  blockLabel,
  decodeHbComment,
  fromDesignDocument,
  isFullDocument,
  protectHandlebars,
  toDesignHtml,
} from './designDoc'
import { createHistory, type DesignHistory } from './designHistory'
import { FormatToolbar, type FormatAction } from './FormatToolbar'
import { alignImage, moveImage, readPlace, wrapImage, type Align } from './imagePosition'
import { changeIndent } from './indent'
import { removeLink, setLink } from './link'
import { LinkDialog, type LinkDialogHandle } from './LinkDialog'
import { insertPageBreak } from './pageBreak'
import { contentHeight, PAGE_SIZES, readPageSize } from './pageSize'
import {
  applyBlockStyle,
  applyInline,
  clearFormat,
  EMPTY_FORMAT,
  firstSize,
  MAX_SIZE,
  MIN_SIZE,
  readFormat,
  setBlockTag,
  toggleList,
} from './textFormat'
import { useSheetZoom } from './useSheetZoom'
import { ZoomSelect } from './ZoomSelect'
import { Icon } from '../../lib/Icon'

// Lo que el padre puede pedirle a este componente (vía ref).
export type DesignEditorHandle = {
  insert: (snippet: string) => string | null // en el cursor; devuelve por qué NO se insertó
  flush: () => string | null // emite YA lo pendiente (onChange) y lo devuelve; null = nada
  replace: (html: string) => void // documento NUEVO: descarta lo pendiente y recarga
}

type DesignEditorProps = {
  html: string
  onChange: (html: string) => void
  onPendingChange?: (pending: boolean) => void // hay texto escrito que aún no se ha emitido
  ref?: Ref<DesignEditorHandle> // React 19: `ref` es un prop normal (sin forwardRef)
  onFocus?: () => void
}

// Estilos SOLO de la vista Diseño (se quitan al serializar: data-design-ui).
const DESIGN_CSS = `<style data-design-ui>
  .__hb-chip { background: #ffe58a; color: #5a4300; border-radius: 3px; padding: 0 3px;
               outline: 1px dashed #c9a400; cursor: default; font: inherit; white-space: nowrap; }
  .__hb-block { display: inline-block; font: 10px/1.5 system-ui, sans-serif; background: #6b8afd;
                color: #fff; padding: 0 5px; border-radius: 3px; margin: 1px 2px; user-select: none;
                cursor: default; }
  [data-design-mark] > td, [data-design-mark] > th { outline: 1px dashed #6b8afd; outline-offset: -1px; }
  [no-print-layout] { display: none !important; }
  body[contenteditable] { outline: none; caret-color: #d0021b; }
  [data-pdf-header], [data-pdf-footer] { outline: 1px dashed #c9a400; outline-offset: -1px; min-height: 1.5em; }
  /* La etiqueta va FUERA de la caja (❌ float: empujaba el texto y lo desordenaba). */
  [data-pdf-header], [data-pdf-footer] { position: relative; display: flow-root; }
  [data-pdf-header] { margin-bottom: 18px; }
  [data-pdf-footer] { margin-top: 18px; }
  [data-pdf-header]::before, [data-pdf-footer]::before { position: absolute; right: 0; font: 10px/1.5 system-ui, sans-serif;
    background: #c9a400; color: #fff; padding: 0 5px; border-radius: 3px; text-align: left; }
  [data-pdf-header]::before { content: "Encabezado"; top: 100%; }
  [data-pdf-footer]::before { content: "Pie de página"; bottom: 100%; }
  img { cursor: pointer; }
  img[data-design-selected] { outline: 3px solid #6b8afd; outline-offset: 1px; }
</style>`

const TABLE_PARENTS = new Set(['TABLE', 'TBODY', 'THEAD', 'TFOOT', 'TR', 'COLGROUP'])
const ZOOM_OPTIONS = [0.5, 0.75, 1, 1.25]

export function DesignEditor({ html, onChange, onPendingChange, ref, onFocus }: DesignEditorProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  // HTML cargado en el iframe. `version` es la key: cada recarga crea un iframe nuevo.
  // ❌ Solo el string: si el cambio externo volvía al HTML cargado al principio, no recargaba.
  const [loaded, setLoaded] = useState({ html, version: 0 })
  // Último HTML que representa el iframe: el cargado o el que emitimos nosotros.
  const lastEmittedRef = useRef(html)
  const htmlRef = useRef(html) // último HTML del padre
  const readyRef = useRef(false) // ¿ya cargó el iframe actual?
  const fullDocumentRef = useRef(isFullDocument(html)) // del documento que hay en el iframe
  const syncTimerRef = useRef<number | undefined>(undefined) // definido = sincronización pendiente
  const queuedRef = useRef<string[]>([]) // inserciones pedidas con el iframe viejo
  const [height, setHeight] = useState(1056)
  const [format, setFormat] = useState(EMPTY_FORMAT)
  // Refs (no estado): son datos del documento del iframe que no se pintan.
  const rangeRef = useRef<Range | null>(null) // última selección dentro del documento
  const historyRef = useRef<DesignHistory | null>(null)
  const historyTimerRef = useRef<number | undefined>(undefined)
  const frameRef = useRef(0) // lectura de la barra pendiente (requestAnimationFrame)
  const pickingColorRef = useRef(false) // selector de color abierto: aún no es un paso de deshacer

  // Imagen elegida con un clic. El nodo (del iframe) va en una ref; el estado guarda solo lo
  // que se PINTA en la barra: su ancho en % (null = no hay imagen elegida).
  const imageRef = useRef<HTMLImageElement | null>(null)
  const linkRef = useRef<LinkDialogHandle>(null)
  const [imageWidth, setImageWidth] = useState<number | null>(null)
  const [imageInBox, setImageInBox] = useState(false) // ¿la imagen está en el encabezado o el pie?
  const [imagePlace, setImagePlace] = useState<{ align: Align; beside: boolean }>({ align: 'left', beside: false })

  // "Latest ref": los listeners del iframe se registran UNA vez por carga; si leyeran
  // `onChange` directamente, usarían la versión de ese render (stale closure). Con una
  // ref siempre llaman a la última. Se actualiza en un efecto (no durante el render).
  const onChangeRef = useRef(onChange)
  const onFocusRef = useRef(onFocus)
  const onPendingRef = useRef(onPendingChange)
  useEffect(() => {
    onChangeRef.current = onChange
    onFocusRef.current = onFocus
    onPendingRef.current = onPendingChange
  })

  // El iframe muestra algo que ya no es lo del padre (o aún está cargando).
  const isStale = () => !readyRef.current || htmlRef.current !== lastEmittedRef.current

  // Recargar el iframe con `next` (iframe nuevo).
  function reload(next: string) {
    lastEmittedRef.current = htmlRef.current = next
    readyRef.current = false
    setLoaded((l) => ({ html: next, version: l.version + 1 }))
  }

  // Cambios EXTERNOS (código, panel): recargar, pero con un pequeño retardo para no
  // recargar 100 KB en cada tecla escrita en el editor de código.
  // ❌ Dejar editable el iframe viejo durante esos 400 ms: lo tecleado ahí pisaba el cambio.
  // ✅ Se bloquea hasta recargar. useLayoutEffect: antes de que pueda llegar otra tecla.
  useLayoutEffect(() => {
    htmlRef.current = html
    const stale = html !== lastEmittedRef.current
    const body = readyRef.current ? getDoc()?.body : null
    if (body) body.contentEditable = String(!stale)
    if (!stale) return
    cancelSync()
    const timer = setTimeout(() => reload(html), 400)
    return () => clearTimeout(timer) // si llega otra tecla antes, se cancela
  }, [html])

  // Al desmontar (cambiar de vista) se emite lo pendiente.
  // ❌ useEffect: su cleanup corre cuando el iframe ya no existe.
  // ✅ useLayoutEffect: su cleanup corre antes de quitarlo del DOM.
  useLayoutEffect(
    () => () => {
      flush()
    },
    [],
  )

  const paper = PAGE_SIZES[readPageSize(html)] // DERIVADO: ancho y alto mínimo de la hoja
  const { zoom, setZoom, scale, deskRef } = useSheetZoom('design', 0.75, paper.width)
  const srcDoc = useMemo(() => {
    const design = toDesignHtml(loaded.html)
    return design.includes('</head>') ? design.replace('</head>', `${DESIGN_CSS}</head>`) : DESIGN_CSS + design
  }, [loaded.html])

  function getDoc() {
    return iframeRef.current?.contentDocument ?? null
  }

  function cancelSync() {
    if (syncTimerRef.current === undefined) return
    clearTimeout(syncTimerRef.current)
    syncTimerRef.current = undefined
    onPendingRef.current?.(false)
  }

  // Documento editado -> plantilla -> padre. Si no hay nada pendiente, no emite nada.
  // Solo lee refs: da igual de qué render sea la función que llaman los listeners.
  function flush(): string | null {
    if (syncTimerRef.current === undefined) return null
    cancelSync()
    const doc = getDoc()
    if (!doc?.body) return null
    const out = fromDesignDocument(doc, fullDocumentRef.current)
    lastEmittedRef.current = htmlRef.current = out
    onChangeRef.current(out)
    return out
  }

  // Todo cambio del documento pasa por aquí: avisar al padre y apuntarlo para deshacer.
  function scheduleSync() {
    if (isStale()) return
    clearTimeout(historyTimerRef.current)
    // Escribir seguido = 1 paso. Con el selector de color abierto lo apunta endColor().
    historyTimerRef.current = pickingColorRef.current ? undefined : window.setTimeout(recordHistory, 500)
    emitLater()
  }

  // Con "debounce": serializar 100 KB en cada tecla sería caro; esperamos 300 ms de pausa.
  function emitLater() {
    clearTimeout(syncTimerRef.current)
    syncTimerRef.current = window.setTimeout(flush, 300)
    onPendingRef.current?.(true) // "sin guardar" desde la primera tecla, no 300 ms después
  }

  // La barra se DERIVA de la selección. Máximo una lectura por fotograma, y si nada cambia se
  // devuelve el mismo objeto: React no vuelve a renderizar en cada tecla.
  function updateFormat() {
    cancelAnimationFrame(frameRef.current)
    frameRef.current = requestAnimationFrame(() => {
      const doc = getDoc()
      const range = currentRange()
      if (!doc || !range) return
      const next = readFormat(doc, range)
      setFormat((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    })
  }

  /** Selección del documento; si se perdió (foco en un desplegable), la última guardada. */
  function currentRange(): Range | null {
    const body = getDoc()?.body
    if (!body) return null
    const selection = body.ownerDocument.getSelection()
    const live = selection?.rangeCount ? selection.getRangeAt(0) : null
    const range = live && body.contains(live.commonAncestorContainer) ? live : rangeRef.current
    return range && body.contains(range.commonAncestorContainer) ? range : null
  }

  function select(range: Range) {
    const selection = range.startContainer.ownerDocument!.getSelection()
    const copy = range.cloneRange() // `range` puede ser el de la propia selección, que se vacía
    selection?.removeAllRanges()
    selection?.addRange(copy)
    rangeRef.current = copy.cloneRange()
  }

  function recordHistory() {
    clearTimeout(historyTimerRef.current)
    historyTimerRef.current = undefined
    historyRef.current?.record()
  }

  function endColor() {
    if (!pickingColorRef.current) return
    pickingColorRef.current = false
    recordHistory()
  }

  // Antes de un cambio suelto (botón, insertar): cierra lo anterior y recuerda el cursor.
  function checkpoint() {
    endColor()
    if (historyTimerRef.current !== undefined) recordHistory()
    historyRef.current?.mark()
  }

  // Antes de un cambio continuo (teclear, deslizar): solo al EMPEZAR la ráfaga.
  function markBurst() {
    endColor()
    if (historyTimerRef.current === undefined) historyRef.current?.mark()
  }

  function travel(direction: -1 | 1) {
    const doc = getDoc()
    if (!doc || isStale()) return
    endColor()
    if (historyTimerRef.current !== undefined) recordHistory() // lo recién escrito también cuenta
    if (!historyRef.current?.step(direction)) return
    selectImage(null)
    fitHeight(doc)
    emitLater() // sin apuntarlo en el historial: es el propio historial
    updateFormat()
  }

  const fitHeight = (doc: Document) => setHeight(Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight))

  function selectImage(img: HTMLImageElement | null) {
    imageRef.current?.removeAttribute('data-design-selected')
    imageRef.current = img
    img?.setAttribute('data-design-selected', '')
    setImageWidth(img ? widthPercent(img) : null)
    setImageInBox(!!img?.closest('[data-pdf-header], [data-pdf-footer]'))
    if (img) setImagePlace(readPlace(img))
  }

  function resizeImage(percent: number) {
    const img = imageRef.current
    if (!img?.isConnected || isStale()) return selectImage(null)
    markBurst()
    img.style.width = `${percent}%`
    img.style.height = 'auto' // mantiene la proporción
    img.removeAttribute('height')
    setImageWidth(percent)
    fitHeight(img.ownerDocument)
    scheduleSync() // cambiar un estilo no dispara `input`
  }

  // Alinear o mover: cambia el DOM del iframe (no el estado de React) y se avisa al padre.
  // `beside` = con el texto al lado.
  function placeImage(change: Align | -1 | 1, beside = false) {
    const img = imageRef.current
    if (!img?.isConnected || isStale()) return selectImage(null)
    checkpoint()
    if (typeof change !== 'string') moveImage(img, change)
    else if (beside && change !== 'center') wrapImage(img, change)
    else alignImage(img, change)
    setImagePlace(readPlace(img))
    setImageWidth(widthPercent(img))
    img.scrollIntoView({ block: 'nearest' })
    fitHeight(img.ownerDocument)
    scheduleSync()
  }

  function removeImage() {
    const img = imageRef.current
    selectImage(null)
    checkpoint()
    img?.remove()
    scheduleSync()
  }

  function addPageBreak() {
    const doc = getDoc()
    if (!doc || isStale()) return
    iframeRef.current?.contentWindow?.focus()
    checkpoint()
    insertPageBreak(doc)
    fitHeight(doc)
    scheduleSync() // cambiar el DOM a mano no dispara `input`
  }

  // Lo que pide la barra. `range`: selección concreta (campo de tamaño); `focus: false`: no
  // sacar el foco del control que se está usando (selector de color, campo de tamaño).
  function runAction(action: FormatAction, options: { range?: Range | null; focus?: boolean } = {}) {
    if (action.type === 'history') return travel(action.direction)
    if (action.type === 'pageBreak') return addPageBreak()
    if (action.type === 'colorEnd') return endColor()
    const doc = getDoc()
    if (!doc || isStale()) return
    const current = currentRange()?.cloneRange()
    const range = options.range?.cloneRange() ?? current
    if (!range || !doc.body.contains(range.commonAncestorContainer)) return // sin cursor: nada
    if (options.focus !== false) iframeRef.current?.contentWindow?.focus()
    select(range)
    // Arrastrar en el selector de color son muchos cambios: un solo paso de deshacer.
    if (action.type !== 'color') checkpoint()
    else if (!pickingColorRef.current) {
      checkpoint()
      pickingColorRef.current = true
    }

    let changed = true
    // finally: aunque una operación falle a medias, lo que cambió se sincroniza y se puede deshacer.
    try {
      if (action.type === 'exec') doc.execCommand(action.command)
      else {
        const next = apply(doc, range, action)
        if (!next) {
          changed = false
          return
        }
        // Se aplicó a una selección guardada y ya pinchaste en otro sitio: tu cursor se queda ahí.
        const movedAway = options.focus === false && options.range && current && !sameRange(current, options.range)
        select(movedAway ? current : next)
        fitHeight(doc)
      }
    } finally {
      if (changed) {
        scheduleSync() // cambiar el DOM a mano no dispara `input`
        if (!pickingColorRef.current) recordHistory()
        updateFormat()
      }
    }
  }

  // Se ejecuta cada vez que el iframe termina de cargar (srcDoc nuevo).
  function handleLoad() {
    const doc = getDoc()
    if (!doc?.body) return
    decorateBlocks(doc)
    readyRef.current = true
    rangeRef.current = null
    clearTimeout(historyTimerRef.current)
    historyTimerRef.current = undefined
    pickingColorRef.current = false
    historyRef.current = createHistory(doc.body) // documento nuevo: historial nuevo
    fullDocumentRef.current = isFullDocument(loaded.html)
    // Si el padre cambió mientras cargaba, este documento ya nace viejo.
    doc.body.contentEditable = String(!isStale())
    doc.body.spellcheck = false
    // El foco sale del iframe (pestaña, panel, Guardar, otro editor): emitir ya.
    doc.defaultView?.addEventListener('blur', () => flush())
    doc.addEventListener('input', scheduleSync)
    // ANTES que keepContainers: recuerda el cursor previo a lo que se va a escribir.
    doc.addEventListener('beforeinput', (e) => {
      if (!e.inputType.startsWith('history')) markBurst()
    })
    doc.addEventListener('beforeinput', keepContainers)
    // Ctrl+Z / Ctrl+Y (y "Deshacer" del menú contextual) van a NUESTRA pila.
    doc.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (key === 'k') {
        e.preventDefault() // si no, el navegador lo usa para su buscador
        linkRef.current?.open()
        return
      }
      if (key !== 'z' && key !== 'y') return
      e.preventDefault()
      travel(key === 'y' || e.shiftKey ? 1 : -1)
    })
    doc.addEventListener('beforeinput', (e) => {
      if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return
      e.preventDefault()
      travel(e.inputType === 'historyUndo' ? -1 : 1)
    })
    // Tab / Shift+Tab = sangría. ❌ Capturar Tab sin salida deja atrapado a quien usa teclado.
    // ✅ Tras Esc, el siguiente Tab (o Shift+Tab) hace lo nativo: sacar el foco del documento.
    // Variable local y no estado: no pinta nada y vive lo mismo que este documento.
    let leaving = false
    doc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') leaving = true
      else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!leaving) {
          e.preventDefault()
          runAction({ type: 'indent', delta: e.shiftKey ? -1 : 1 })
        }
        leaving = false
      } else if (e.key !== 'Shift') leaving = false
    })
    doc.addEventListener('mousedown', () => (leaving = false))
    selectImage(null) // documento nuevo: la imagen elegida ya no existe
    // nodeName y no `instanceof`: el iframe tiene sus propios constructores.
    doc.addEventListener('click', (e) => {
      const target = e.target as Element
      // Editando, un enlace no se sigue (tampoco mientras el iframe está bloqueado por recargar).
      if (target.closest('a[href], area[href]')) e.preventDefault()
      selectImage(target.nodeName === 'IMG' ? (target as HTMLImageElement) : null)
      const pageBreak = target.closest('[data-page-break]')
      if (pageBreak && !isStale() && window.confirm('¿Quitar este salto de página?')) {
        checkpoint()
        pageBreak.remove()
        fitHeight(doc)
        scheduleSync()
      }
    })
    // Borrada con el teclado: ocultar la barra.
    doc.addEventListener('input', () => {
      if (imageRef.current && !imageRef.current.isConnected) selectImage(null)
    })
    doc.addEventListener('selectionchange', () => {
      const selection = doc.getSelection()
      if (selection?.rangeCount) rangeRef.current = selection.getRangeAt(0).cloneRange()
      updateFormat()
    })
    doc.addEventListener('focusin', () => onFocusRef.current?.())
    setHeight(contentHeight(iframeRef.current!))
    if (!isStale()) queuedRef.current.splice(0).forEach(insertNow)
  }

  function insertNow(snippet: string): string | null {
    // ❌ execCommand('insertHTML'): Chrome saca el chip FUERA del párrafo si el cursor
    //    está al final de un bloque (comprobado). ✅ Range API: inserción exacta.
    //    Contra: esa inserción no entra en el Ctrl+Z nativo (el chip se borra con Retroceso).
    const doc = getDoc()
    const win = iframeRef.current?.contentWindow
    if (!doc || !win) return null
    win.focus() // recupera la selección que había en el iframe
    const selection = doc.getSelection()
    let range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    if (!range || !doc.body.contains(range.commonAncestorContainer)) {
      // Sin cursor en el documento: insertar al final.
      range = doc.createRange()
      range.selectNodeContents(doc.body)
      range.collapse(false)
      const footer = doc.querySelector('body > [data-pdf-footer]')
      if (footer) {
        range.setStartBefore(footer) // "al final" es antes del pie de página
        range.collapse(true)
      }
    }
    checkpoint()
    // Misma conversión que al cargar: {{a}} -> chip; {{#each}} -> comentarios + chips.
    const template = doc.createElement('template')
    template.innerHTML = protectHandlebars(snippet)
    const lastNode = template.content.lastChild
    // Una tabla no cabe dentro de un <p>, de otra tabla ni de un {{#each}}: se busca dónde.
    if (!isBlockSnippet(snippet)) range.deleteContents() // si había texto seleccionado, el comodín lo reemplaza
    else if (!makeRoomForBlock(doc, range)) return UNSAFE_INSERT
    // Una imagen cambia el alto del documento cuando termina de decodificarse: ajustar el iframe.
    template.content.querySelectorAll('img').forEach((img) =>
      img.addEventListener(
        'load',
        () => {
          setHeight(Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight))
          if (img.isConnected) selectImage(img) // recién subida: sus opciones quedan a la vista
        },
        { once: true },
      ),
    )
    range.insertNode(template.content)
    if (lastNode) {
      range.setStartAfter(lastNode) // cursor justo detrás de lo insertado
      range.collapse(true)
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    decorateBlocks(doc) // etiquetas para bloques nuevos ({{#each}} insertado)
    scheduleSync()
    return null
  }

  // API imperativa para el padre.
  useImperativeHandle(ref, () => ({
    insert(snippet: string) {
      // Con el iframe viejo se encola: se inserta al terminar de recargar.
      if (!isStale()) return insertNow(snippet)
      // Un bloque puede ser rechazado y quien llama necesita saberlo ahora: no se encola.
      if (isBlockSnippet(snippet)) return 'La vista Diseño se está actualizando: vuelve a insertar en un momento.'
      queuedRef.current.push(snippet)
      return null
    },
    flush,
    replace(next: string) {
      cancelSync() // lo pendiente era del documento anterior: no debe pisar al nuevo
      queuedRef.current = []
      reload(next)
    },
  }))

  return (
    <div className="preview design-editor">
      <div className="preview-toolbar design-toolbar">
        <FormatToolbar format={format} onAction={runAction} getRange={currentRange} onLink={() => linkRef.current?.open()} />
      </div>
      <LinkDialog ref={linkRef} getRange={currentRange} onAction={runAction} />

      {imageWidth !== null && (
        // ❌ Antes: 13 botones seguidos sin agrupar. ✅ Ahora: tamaño, posición y quitar.
        <div className="image-size" role="toolbar" aria-label="Imagen seleccionada">
          <label>
            Tamaño
            <input type="range" min={5} max={100} value={imageWidth} onChange={(e) => resizeImage(Number(e.target.value))} />
            <output>{imageWidth}%</output>
          </label>
          <span className="toolbar-sep" />
          <div className="image-group" role="group" aria-label="Posición de la imagen">
            <span>Posición</span>
            {(
              [
                ['left', 'Izquierda'],
                ['center', 'Centro'],
                ['right', 'Derecha'],
              ] as const
            ).map(([align, label]) => (
              <button
                key={align}
                type="button"
                aria-pressed={imagePlace.align === align}
                disabled={imagePlace.beside && align === 'center'}
                onClick={() => placeImage(align, imagePlace.beside)}
              >
                {label}
              </button>
            ))}
          </div>
          <label title="La imagen queda a un lado y el texto en el otro">
            <input
              type="checkbox"
              checked={imagePlace.beside}
              onChange={(e) => placeImage(imagePlace.align === 'right' ? 'right' : 'left', e.target.checked)}
            />
            Texto al lado
          </label>
          {!imageInBox && (
            <div className="image-group" role="group" aria-label="Mover la imagen">
              <button type="button" aria-label="Subir" title="Subir un bloque" onClick={() => placeImage(-1)}>
                <Icon name="arrowUp" />
              </button>
              <button type="button" aria-label="Bajar" title="Bajar un bloque" onClick={() => placeImage(1)}>
                <Icon name="arrowDown" />
              </button>
            </div>
          )}
          <button type="button" className="image-remove" onClick={removeImage}>
            <Icon name="trash" /> Quitar
          </button>
        </div>
      )}

      {/* El Zoom flota sobre la mesa: así la barra de formato cabe en una fila. */}
      <div className="desk-frame">
        <div className="preview-desk" ref={deskRef}>
          <div className="preview-sheet" style={{ zoom: scale, width: paper.width }}>
            {/* Sin "allow-scripts": los <script> de la plantilla no corren. allow-same-origin:
                necesario para que NOSOTROS (el padre) podamos editar y leer su documento. */}
            <iframe
              key={loaded.version}
              ref={iframeRef}
              title="Documento editable. Tab aplica sangría; para salir: Esc y luego Tab"
              sandbox="allow-same-origin"
              srcDoc={srcDoc}
              onLoad={handleLoad}
              style={{ height, minHeight: paper.height }}
            />
          </div>
        </div>
        <ZoomSelect value={zoom} options={ZOOM_OPTIONS} onChange={setZoom} />
      </div>
    </div>
  )
}

const sameRange = (a: Range, b: Range) =>
  a.startContainer === b.startContainer && a.startOffset === b.startOffset && a.endContainer === b.endContainer && a.endOffset === b.endOffset

// Formato con DOM propio. null = en ese sitio no se puede y no se tocó nada.
function apply(doc: Document, range: Range, action: Exclude<FormatAction, { type: 'history' | 'pageBreak' | 'exec' | 'colorEnd' }>) {
  switch (action.type) {
    case 'block':
      return setBlockTag(doc, range, action.tag)
    case 'font':
      return applyInline(doc, range, 'font-family', action.stack)
    case 'size':
      return applyInline(doc, range, 'font-size', `${action.size}pt`)
    case 'step': {
      // 13.5 pt: "+" da 14 y "−" da 13.
      const now = firstSize(doc, range)
      const size = action.delta > 0 ? Math.floor(now) + 1 : Math.ceil(now) - 1
      return applyInline(doc, range, 'font-size', `${Math.min(MAX_SIZE, Math.max(MIN_SIZE, size))}pt`)
    }
    case 'color':
      return applyInline(doc, range, 'color', action.color)
    case 'align':
      return applyBlockStyle(doc, range, 'text-align', action.align)
    case 'lineHeight':
      return applyBlockStyle(doc, range, 'line-height', action.value)
    case 'list':
      return toggleList(doc, range, action.tag)
    case 'indent':
      return changeIndent(doc, range, action.delta)
    case 'clear':
      return clearFormat(doc, range)
    case 'link':
      return setLink(doc, range, action.url, action.label)
    case 'unlink':
      return removeLink(doc, range)
  }
}

// Bloques de TEXTO: ahí Enter puede partir el elemento sin riesgo.
const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, pre'

// ❌ Con texto suelto dentro de <div class="page"> (o del encabezado/pie), el Enter nativo parte
//    ESE contenedor: aparece otra hoja entera (o un segundo encabezado).
// ✅ Fuera de un bloque de texto, Enter solo baja de línea (<br>).
function keepContainers(e: Event) {
  if ((e as InputEvent).inputType !== 'insertParagraph') return
  const doc = (e.target as Node).ownerDocument!
  const node = doc.getSelection()?.anchorNode
  // nodeType y no `instanceof`: el iframe tiene sus propios constructores.
  const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement
  if (element?.closest(TEXT_BLOCKS)) return
  e.preventDefault()
  doc.execCommand('insertLineBreak') // entra en el Ctrl+Z y dispara `input`
}

/** Ancho actual de la imagen respecto al bloque que la contiene (1-100). */
function widthPercent(img: HTMLImageElement) {
  let box = img.parentElement
  while (box && box.clientWidth === 0) box = box.parentElement // un <span> en línea mide 0
  if (!box) return 100
  const style = img.ownerDocument.defaultView!.getComputedStyle(box)
  const available = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  return Math.min(100, Math.max(5, Math.round((img.offsetWidth / available) * 100)))
}

// Marca visualmente los bloques Handlebars (que en el DOM son comentarios invisibles).
// Todo lo añadido lleva data-design-ui / data-design-mark y se quita al serializar.
function decorateBlocks(doc: Document) {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT)
  const comments: Comment[] = []
  while (walker.nextNode()) comments.push(walker.currentNode as Comment)

  for (const comment of comments) {
    const mustache = decodeHbComment(comment)
    if (!mustache) continue
    // Idempotente: si ya tiene etiqueta (se llamó antes), no duplicarla.
    // (nodeType y no `instanceof Element`: el iframe tiene sus PROPIOS constructores,
    //  así que instanceof con el Element de la app daría siempre false.)
    const prev = comment.previousSibling
    if (prev?.nodeType === Node.ELEMENT_NODE && (prev as Element).hasAttribute('data-design-ui')) continue
    const parent = comment.parentElement
    if (parent && TABLE_PARENTS.has(parent.tagName)) {
      // Dentro de una tabla no puede ir un <span>: marcamos la fila siguiente.
      const next = comment.nextElementSibling
      if (next && !mustache.startsWith('{{/')) next.setAttribute('data-design-mark', blockLabel(mustache))
      continue
    }
    const label = doc.createElement('span')
    label.className = '__hb-block'
    label.contentEditable = 'false'
    label.setAttribute('data-design-ui', '')
    label.title = mustache
    label.textContent = blockLabel(mustache)
    comment.before(label)
  }
}
