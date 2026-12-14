// «Nueva condición»: si / si no, si / si no. Solo ESCRIBE Handlebars en el HTML; la variable
// aparece después en el panel porque la lista se DERIVA del HTML.
//
// 🔑 Estado local: lo que se está escribiendo en este formulario no le importa a nadie más.
import { useState, type FormEvent } from 'react'
import { conditionSnippet, isValidValue, type ConditionCase } from './conditions'
import { Icon } from '../../lib/Icon'

type Row = ConditionCase & { id: number } // id estable para `key` (❌ key={index} al quitar filas)

const emptyRow = (id: number): Row => ({ id, value: '', text: '' })

type ConditionFormProps = {
  variableKeys: string[] // sugerencias
  onInsert: (snippet: string) => void
  disabled?: boolean
}

export function ConditionForm({ variableKeys, onInsert, disabled = false }: ConditionFormProps) {
  const [key, setKey] = useState('')
  const [rows, setRows] = useState<Row[]>([emptyRow(0)])
  const [otherwise, setOtherwise] = useState('')

  // DERIVADO: no se guarda "es válido" en el estado.
  const cleanKey = key.trim()
  const validKey = /^[A-Za-z][\w-]{0,49}$/.test(cleanKey)
  const valid = validKey && rows.every((r) => isValidValue(r.value) && r.text !== '')

  const update = (id: number, change: Partial<ConditionCase>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...change } : r)))

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    onInsert(conditionSnippet(cleanKey, rows, otherwise))
    setKey('')
    setRows([emptyRow(0)])
    setOtherwise('')
  }

  return (
    <details className="panel-card condition-form">
      <summary>
        <Icon name="branch" /> Condición (si / si no)
      </summary>
      <form className="variable-form" onSubmit={handleSubmit}>
        <label>
          Variable
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="nota" list="condition-keys" />
        </label>
        <datalist id="condition-keys">
          {variableKeys.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        {cleanKey !== '' && !validKey && <p className="error">Letras, números, "_" o "-"; empieza por letra</p>}

        {rows.map((row, i) => (
          <fieldset key={row.id}>
            <legend>{i === 0 ? 'Si es igual a' : 'Si no, si es igual a'}</legend>
            <input value={row.value} onChange={(e) => update(row.id, { value: e.target.value })} placeholder="1" aria-label="Valor" />
            <input value={row.text} onChange={(e) => update(row.id, { text: e.target.value })} placeholder="mostrar: Nota A" aria-label="Texto a mostrar" />
            {row.value !== '' && !isValidValue(row.value) && <p className="error">Sin comillas, llaves ni &lt;&gt;</p>}
            {i > 0 && (
              <button type="button" onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}>
                Quitar caso
              </button>
            )}
          </fieldset>
        ))}
        <button type="button" onClick={() => setRows((prev) => [...prev, emptyRow(prev[prev.length - 1].id + 1)])}>
          + Otro caso (else if)
        </button>

        <label>
          Si no (opcional)
          <input value={otherwise} onChange={(e) => setOtherwise(e.target.value)} placeholder="mostrar: Nota B" />
        </label>
        <button type="submit" disabled={!valid || disabled}>
          Insertar en el cursor
        </button>
      </form>
    </details>
  )
}
