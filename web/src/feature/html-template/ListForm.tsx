// «Nueva lista»: nombre + columnas, como tabla o viñetas. Solo ESCRIBE el HTML con {{#each}};
// la lista aparece después en el panel porque se DERIVA del HTML.
//
// 🔑 Estado local: solo lo que se está escribiendo. Los errores y "es válido" se DERIVAN.
import { useState, type FormEvent } from 'react'
import { columnError, listNameError, listSnippet, type ListDisplay } from './lists'
import { Icon } from '../../lib/Icon'

type Column = { id: number; name: string } // id estable para `key` (❌ key={index} al quitar columnas)

type ListFormProps = {
  existingKeys: string[] // el nombre de la lista no puede repetir una variable
  onInsert: (snippet: string) => string | null // devuelve el motivo si no se pudo insertar
  disabled?: boolean
}

export function ListForm({ existingKeys, onInsert, disabled = false }: ListFormProps) {
  const [name, setName] = useState('')
  const [columns, setColumns] = useState<Column[]>([{ id: 0, name: '' }])
  const [display, setDisplay] = useState<ListDisplay>('table')
  const [insertError, setInsertError] = useState<string | null>(null) // del último intento

  // ❌ useState + useEffect para los errores: irían un render por detrás.
  // ✅ Se calculan en cada render a partir de lo escrito y de las variables del documento.
  const cleanName = name.trim()
  const cleanColumns = columns.map((c) => c.name.trim())
  const nameError = listNameError(cleanName, existingKeys)
  const columnErrors = cleanColumns.map((c, i) => columnError(c, cleanColumns.slice(0, i)))
  const valid = !nameError && columnErrors.every((e) => e === null)

  const rename = (id: number, value: string) =>
    setColumns((prev) => prev.map((c) => (c.id === id ? { ...c, name: value } : c)))

  function handleSubmit(e: FormEvent) {
    e.preventDefault() // Enter en un input también envía: por eso se revalida aquí
    if (!valid || disabled) return
    const error = onInsert(listSnippet(cleanName, cleanColumns, display))
    setInsertError(error)
    if (error) return // no se limpia: se corrige el cursor y se vuelve a pulsar
    setName('')
    setColumns([{ id: 0, name: '' }])
    setDisplay('table')
  }

  return (
    <details className="panel-card list-form">
      <summary>
        <Icon name="table" /> Nueva lista
      </summary>
      <form className="variable-form" onSubmit={handleSubmit}>
        <label>
          Nombre de la lista
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="nombre-lista" />
        </label>
        {/* Vacío no se marca en rojo: aún no has escrito nada (el botón ya está deshabilitado). */}
        {cleanName !== '' && nameError && <p className="error">{nameError}</p>}

        <fieldset>
          <legend>Columnas</legend>
          {columns.map((column, i) => (
            <div key={column.id}>
              <div className="list-column">
                <input
                  value={column.name}
                  onChange={(e) => rename(column.id, e.target.value)}
                  placeholder={`columna-${i + 1}`}
                  aria-label={`Columna ${i + 1}`}
                />
                <button
                  type="button"
                  disabled={columns.length === 1}
                  onClick={() => setColumns((prev) => prev.filter((c) => c.id !== column.id))}
                  title="Quitar columna"
                  aria-label={`Quitar columna ${i + 1}`}
                >
                  <Icon name="close" />
                </button>
              </div>
              {cleanColumns[i] !== '' && columnErrors[i] && <p className="error">{columnErrors[i]}</p>}
            </div>
          ))}
          <button
            type="button"
            onClick={() => setColumns((prev) => [...prev, { id: prev[prev.length - 1].id + 1, name: '' }])}
          >
            + Agregar columna
          </button>
        </fieldset>

        <label>
          Mostrar como
          <select value={display} onChange={(e) => setDisplay(e.target.value as ListDisplay)}>
            <option value="table">Tabla</option>
            <option value="bullets">Viñetas</option>
          </select>
        </label>
        <button type="submit" disabled={!valid || disabled}>
          Insertar en el cursor
        </button>
        {insertError && (
          <p className="error" role="alert">
            <Icon name="warning" /> {insertError}
          </p>
        )}
      </form>
    </details>
  )
}
