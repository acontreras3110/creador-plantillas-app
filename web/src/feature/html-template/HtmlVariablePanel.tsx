// Panel de variables del MODO HTML.
//
// Diferencia con el modo visual: aquí las variables NO se "definen" a mano. Salen del
// propio HTML (DERIVADAS del análisis con Handlebars). Lo único que se guarda como
// estado es la configuración de cada una (obligatoria u opcional) -> `requiredByKey`.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { DetectedVariable } from './analyze'
import { ConditionForm } from './ConditionForm'
import type { Part } from './headerFooter'
import { imageTag } from './images'
import { ImageButton } from './ImageTools'
import { ListForm } from './ListForm'
import type { Margins } from './margins'
import { MarginsSection } from './MarginsSection'
import type { PageSize } from './pageSize'
import type { Watermark } from './watermark'
import { WatermarkSection } from './WatermarkSection'
import { Icon, type IconName } from '../../lib/Icon'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { plural } from '../../lib/plural'
import { useDismiss } from '../../lib/useDismiss'

type HtmlVariablePanelProps = {
  variables: DetectedVariable[]
  isRequired: (key: string) => boolean
  onToggleRequired: (key: string) => void
  onInsert: (snippet: string) => string | null // null = insertado
  insertDisabled?: boolean // en "Vista previa" no hay cursor donde insertar
  hasHeader: boolean // DERIVADOS del html: el padre los calcula, aquí no se guardan
  hasFooter: boolean
  onTogglePart: (part: Part) => void
  watermark: Watermark | null
  onWatermarkChange: (next: Watermark | null) => void
  pageSize: PageSize
  onPageSizeChange: (next: PageSize) => void
  margins: Margins | null
  onMarginsChange: (next: Margins | null) => void
}

// Herramientas del panel. En pantalla ancha cada una es un icono de la barra; en estrecha se ve todo apilado.
const TOOLS = [
  { id: 'variables', label: 'Variables', short: 'Variables', icon: 'tag', group: 'insert' },
  { id: 'list', label: 'Nueva lista', short: 'Lista', icon: 'table', group: 'insert' },
  { id: 'image', label: 'Imagen', short: 'Imagen', icon: 'image', group: 'insert' },
  { id: 'condition', label: 'Condición (si / si no)', short: 'Condición', icon: 'branch', group: 'insert' },
  { id: 'header', label: 'Encabezado y pie', short: 'Encabezado', icon: 'headerFooter', group: 'page' },
  { id: 'margins', label: 'Tamaño y márgenes', short: 'Márgenes', icon: 'ruler', group: 'page' },
  { id: 'watermark', label: 'Marca de agua', short: 'Marca', icon: 'drop', group: 'page' },
] as const satisfies readonly { id: string; label: string; short: string; icon: IconName; group: 'insert' | 'page' }[]

type ToolId = (typeof TOOLS)[number]['id']

export function HtmlVariablePanel({
  variables,
  isRequired,
  onToggleRequired,
  onInsert,
  insertDisabled = false,
  hasHeader,
  hasFooter,
  onTogglePart,
  watermark,
  onWatermarkChange,
  pageSize,
  onPageSizeChange,
  margins,
  onMarginsChange,
}: HtmlVariablePanelProps) {
  const [query, setQuery] = useState('')
  const [newKey, setNewKey] = useState('')

  // ---------- Barra de iconos (solo >900px) ----------
  // Se guarda SOLO cuál está abierto (uno a la vez); si se ve la barra o no es DERIVADO de la pantalla.
  const isRail = useMediaQuery('(min-width: 901px)')
  const [active, setActive] = useState<ToolId | null>(null)
  const openTool = isRail ? active : null
  const asideRef = useRef<HTMLElement>(null)
  const buttons = useRef(new Map<ToolId, HTMLButtonElement>())
  // Último gesto DENTRO de la barra/panel (ms). Insertar enfoca el iframe y eso es un `blur` de la
  // ventana; sin esta marca ese blur cerraría «Variables» tras cada inserción.
  const lastInside = useRef(0)

  // Cada tarjeta es un <details> (no controlado). En la barra el icono ya es el «abrir»: se dejan abiertas
  // y su <summary> no es enfocable.
  // ❌ Tab + Enter sobre el summary plegaba la tarjeta y, con pointer-events:none, no se podía reabrir.
  // ✅ Sin foco en el summary, y se fuerza `open` cada vez que cambia el panel mostrado.
  useEffect(() => {
    asideRef.current?.querySelectorAll('details').forEach((d) => {
      const summary = d.querySelector(':scope > summary')
      if (isRail) {
        d.open = true
        summary?.setAttribute('tabindex', '-1')
      } else summary?.removeAttribute('tabindex')
    })
  }, [isRail, openTool])

  // Mientras hay un panel abierto: clic fuera y clic dentro del iframe de Diseño lo cierran
  // (también tras insertar, cuando el foco ya está en el iframe).
  useDismiss(openTool !== null, asideRef, () => setActive(null), () => Date.now() - lastInside.current <= 1000)

  // Escape con el foco en la página: cierra y el foco vuelve al icono.
  useEffect(() => {
    if (!openTool) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setActive(null)
      buttons.current.get(openTool)?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [openTool])

  // El panel arranca donde está la barra (no en el borde de la ventana): su alto máximo es lo que queda
  // debajo, medido al abrir, al redimensionar y al hacer scroll (la barra es sticky: su posición cambia).
  // ❌ max-height: calc(100vh - 16px) -> en ventanas bajas el panel se salía por abajo.
  useEffect(() => {
    const aside = asideRef.current
    if (!openTool || !aside) return
    const fit = () => {
      const room = window.innerHeight - aside.getBoundingClientRect().top - 16
      aside.style.setProperty('--pane-max', `${Math.max(160, room)}px`)
    }
    fit()
    window.addEventListener('resize', fit)
    window.addEventListener('scroll', fit, { passive: true })
    return () => {
      window.removeEventListener('resize', fit)
      window.removeEventListener('scroll', fit)
    }
  }, [openTool])

  /** Un panel de la barra. Siempre MONTADO (solo `hidden`): así no se pierde lo escrito en los formularios. */
  // ❌ {openTool === id && children}: desmontar borraba lo escrito en ListForm/ConditionForm/búsqueda.
  // ✅ montado siempre; en pantalla estrecha `hidden` es false y se ve todo apilado como antes.
  const pane = (id: ToolId, children: ReactNode) => {
    const tool = TOOLS.find((t) => t.id === id)
    return (
      <div
        id={`tool-${id}`}
        className="rail-pane"
        role={isRail ? 'region' : undefined}
        aria-label={isRail ? tool?.label : undefined}
        hidden={isRail && openTool !== id}
      >
        {children}
      </div>
    )
  }

  // Tras insertar bien (null), Lista/Imagen/Condición cierran el panel; «Variables» se queda para insertar varias.
  const insertAndClose = (snippet: string) => {
    const error = onInsert(snippet)
    if (error === null) setActive(null)
    return error
  }

  const q = query.trim().toLowerCase()
  const visible = q === '' ? variables : variables.filter((v) => v.key.toLowerCase().includes(q))
  const lists = variables.filter((v) => v.kind === 'list').length

  // Clave válida para Handlebars: letras, números, "_" y "-" (sin espacios ni llaves).
  const cleanKey = newKey.trim()
  const validKey = /^[A-Za-z][\w-]{0,49}$/.test(cleanKey)

  return (
    <aside
      ref={asideRef}
      className={`variable-panel${isRail ? ' is-rail' : ''}`}
      onPointerDownCapture={() => (lastInside.current = Date.now())}
      onKeyDownCapture={() => (lastInside.current = Date.now())}
    >
      {isRail && (
        <div className="panel-rail" role="toolbar" aria-label="Herramientas" aria-orientation="vertical">
          {TOOLS.map((t, i) => (
            <span key={t.id} className="rail-item">
              {i > 0 && t.group !== TOOLS[i - 1].group && <span className="rail-sep" aria-hidden="true" />}
              <button
                type="button"
                ref={(el) => {
                  if (el) buttons.current.set(t.id, el)
                  else buttons.current.delete(t.id)
                }}
                className="rail-button"
                aria-label={t.label}
                title={t.label}
                aria-expanded={openTool === t.id}
                aria-controls={`tool-${t.id}`}
                onClick={() => setActive((now) => (now === t.id ? null : t.id))}
              >
                <Icon name={t.icon} />
                {/* El nombre accesible (aria-label) contiene este texto visible. */}
                <span className="rail-label">{t.short}</span>
              </button>
            </span>
          ))}
        </div>
      )}
      <section className="panel-group" aria-labelledby="panel-insertar">
        <h2 id="panel-insertar">Insertar</h2>
        {pane('variables', <details className="panel-card" open>
          <summary>
            <Icon name="tag" /> Variables{' '}
            <span className="count">
              {variables.length}
              {lists > 0 && ` · ${plural(lists, 'lista')}`}
            </span>
          </summary>

          <input
            type="search"
            className="variable-search"
            placeholder="Buscar variable…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />

          {variables.length === 0 && <p className="muted">El documento todavía no tiene variables.</p>}

          <ul className="variable-list">
            {visible.map((v) => (
              <li key={v.key}>
                <button
                  type="button"
                  className="variable-insert"
                  disabled={insertDisabled}
                  onClick={() => onInsert(v.kind === 'value' ? `{{${v.key}}}` : eachSnippet(v.key, v.fields))}
                  title="Insertar en el cursor del editor"
                >
                  <span className="variable-label">
                    {v.kind === 'list' && <Icon name="list" />} {v.key}
                  </span>
                  {v.kind === 'list' && (
                    <code className="variable-key">{v.fields.length > 0 ? v.fields.join(', ') : 'sin campos'}</code>
                  )}
                </button>
                {/* Interruptor: el texto dice el estado, así no depende solo del color. */}
                <button
                  type="button"
                  role="switch"
                  className="variable-required"
                  aria-checked={isRequired(v.key)}
                  aria-label={`Obligatoria: ${v.key}`}
                  onClick={() => onToggleRequired(v.key)}
                  title={isRequired(v.key) ? 'Clic para hacerla opcional' : 'Clic para hacerla obligatoria'}
                >
                  <span className="switch-track" aria-hidden="true" />
                  {isRequired(v.key) ? 'Obligatoria' : 'Opcional'}
                </button>
              </li>
            ))}
          </ul>
          <p className="muted legend">Clic en una variable para insertarla en el documento.</p>

          {/* Crear un comodín nuevo = escribirlo en el HTML. Aparece en la lista solo
              (porque la lista se DERIVA del HTML). */}
          <form
            className="variable-form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!validKey) return
              onInsert(`{{${cleanKey}}}`)
              setNewKey('')
            }}
          >
            <h3>Nueva variable</h3>
            <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="nombre-variable" />
            {cleanKey !== '' && !validKey && <p className="error">Letras, números, "_" o "-"; empieza por letra</p>}
            <button type="submit" className="primary" disabled={!validKey || insertDisabled}>
              Insertar en el cursor
            </button>
          </form>
        </details>)}

        {pane('list', <ListForm existingKeys={variables.map((v) => v.key)} onInsert={insertAndClose} disabled={insertDisabled} />)}

        {pane('image', <details className="panel-card image-section">
          <summary>
            <Icon name="image" /> Imagen
          </summary>
          <div className="variable-form">
            <p className="muted">Pon el cursor en el documento y elige un archivo.</p>
            <ImageButton
              label="Cargar imagen e insertar"
              disabled={insertDisabled}
              onPick={(dataUrl, fileName) => insertAndClose(imageTag(dataUrl, fileName))}
            />
          </div>
        </details>)}

        {pane(
          'condition',
          <ConditionForm
            variableKeys={variables.filter((v) => v.kind === 'value').map((v) => v.key)}
            onInsert={insertAndClose}
            disabled={insertDisabled}
          />,
        )}
      </section>

      <section className="panel-group" aria-labelledby="panel-pagina">
        <h2 id="panel-pagina">Página</h2>
        {pane('header', <details className="panel-card">
          <summary>
            <Icon name="headerFooter" /> Encabezado y pie
          </summary>
          <div className="variable-form">
            <p className="muted">Se repiten en cada página del PDF. Edita su texto en Diseño.</p>
            <button type="button" onClick={() => onTogglePart('header')}>
              {hasHeader ? 'Quitar encabezado' : 'Agregar encabezado'}
            </button>
            <button type="button" onClick={() => onTogglePart('footer')}>
              {hasFooter ? 'Quitar pie de página' : 'Agregar pie con número de página'}
            </button>
          </div>
        </details>)}

        {pane('margins', <MarginsSection pageSize={pageSize} onPageSizeChange={onPageSizeChange} margins={margins} onChange={onMarginsChange} />)}

        {pane('watermark', <WatermarkSection watermark={watermark} onChange={onWatermarkChange} />)}
      </section>
    </aside>
  )
}

function eachSnippet(key: string, fields: string[]) {
  const body = fields.length > 0 ? fields.map((f) => `{{this.${f}}}`).join(' ') : '{{this.campo}}'
  return `{{#each ${key}}}${body}{{/each}}`
}
