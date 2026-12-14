// Panel de variables del MODO HTML.
//
// Diferencia con el modo visual: aquí las variables NO se "definen" a mano. Salen del
// propio HTML (DERIVADAS del análisis con Handlebars). Lo único que se guarda como
// estado es la configuración de cada una (obligatoria u opcional) -> `requiredByKey`.
import { useState } from 'react'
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
import { Icon } from '../../lib/Icon'
import { plural } from '../../lib/plural'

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

  const q = query.trim().toLowerCase()
  const visible = q === '' ? variables : variables.filter((v) => v.key.toLowerCase().includes(q))
  const lists = variables.filter((v) => v.kind === 'list').length

  // Clave válida para Handlebars: letras, números, "_" y "-" (sin espacios ni llaves).
  const cleanKey = newKey.trim()
  const validKey = /^[A-Za-z][\w-]{0,49}$/.test(cleanKey)

  return (
    <aside className="variable-panel">
      <section className="panel-group" aria-labelledby="panel-insertar">
        <h2 id="panel-insertar">Insertar</h2>
        <details className="panel-card" open>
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
        </details>

        <ListForm existingKeys={variables.map((v) => v.key)} onInsert={onInsert} disabled={insertDisabled} />

        <details className="panel-card image-section">
          <summary>
            <Icon name="image" /> Imagen
          </summary>
          <div className="variable-form">
            <p className="muted">Pon el cursor en el documento y elige un archivo.</p>
            <ImageButton
              label="Cargar imagen e insertar"
              disabled={insertDisabled}
              onPick={(dataUrl, fileName) => onInsert(imageTag(dataUrl, fileName))}
            />
          </div>
        </details>

        <ConditionForm
          variableKeys={variables.filter((v) => v.kind === 'value').map((v) => v.key)}
          onInsert={onInsert}
          disabled={insertDisabled}
        />
      </section>

      <section className="panel-group" aria-labelledby="panel-pagina">
        <h2 id="panel-pagina">Página</h2>
        <details className="panel-card">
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
        </details>

        <MarginsSection pageSize={pageSize} onPageSizeChange={onPageSizeChange} margins={margins} onChange={onMarginsChange} />

        <WatermarkSection watermark={watermark} onChange={onWatermarkChange} />
      </section>
    </aside>
  )
}

function eachSnippet(key: string, fields: string[]) {
  const body = fields.length > 0 ? fields.map((f) => `{{this.${f}}}`).join(' ') : '{{this.campo}}'
  return `{{#each ${key}}}${body}{{/each}}`
}
