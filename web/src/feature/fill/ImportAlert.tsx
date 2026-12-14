// Alerta tras rellenar desde JSON: qué obligatorios faltan y qué venía mal.
//
// 🔑 Lo que falta NO se guarda en estado: se DERIVA de los valores actuales en cada render, así
//    la lista se acorta sola al completar campos.
//    ❌ useState(faltantes) al importar: habría que acordarse de actualizarlo en cada tecla.
//    ✅ En estado solo va lo que no se puede deducir del formulario: los problemas del JSON.
//
// Cuando no queda nada, la alerta se CIERRA (problems = null).
//    ❌ Solo no pintarla: al borrar un obligatorio mucho después, la importación "reaparecía".
//
// useWatch aquí (y no en DynamicForm): por tecla se re-renderiza solo la alerta.
import { useEffect } from 'react'
import { useWatch, type Control } from 'react-hook-form'
import type { FormField, FormValues } from './formModel'
import { pendingImport, type ImportProblem } from './jsonImport'
import { Icon } from '../../lib/Icon'

const MAX_LINES = 30

type ImportAlertProps = {
  control: Control<FormValues>
  fields: FormField[]
  problems: ImportProblem[] | null // null = no se ha importado (o ya se cerró)
  onClose: () => void
}

export function ImportAlert({ control, fields, problems, onClose }: ImportAlertProps) {
  const values = useWatch({ control }) as FormValues
  const pending = problems ? pendingImport(fields, values, problems) : null
  const resolved = pending !== null && pending.missing.length === 0 && pending.problems.length === 0

  // El estado es del padre: no se le puede cambiar durante el render, se avisa desde un efecto.
  // `onClose` fuera de las dependencias a propósito: es una función nueva en cada render.
  useEffect(() => {
    if (resolved) onClose()
    // oxlint-disable-next-line react/exhaustive-deps
  }, [resolved])

  if (!pending || resolved) return null

  return (
    <div className="result-notice import-alert" role="status">
      <button type="button" className="import-alert-close" onClick={onClose} title="Cerrar aviso" aria-label="Cerrar aviso">
        <Icon name="close" />
      </button>
      {pending.missing.length > 0 && <Lines title="Faltan datos obligatorios" lines={pending.missing} />}
      {pending.problems.length > 0 && <Lines title="Problemas en el JSON" lines={pending.problems} />}
    </div>
  )
}

function Lines({ title, lines }: { title: string; lines: string[] }) {
  return (
    <>
      <strong>
        <Icon name="warning" /> {title} ({lines.length})
      </strong>
      <ul>
        {lines.slice(0, MAX_LINES).map((line, i) => (
          // key={i}: lista de solo lectura, sin estado por elemento.
          <li key={i}>{line}</li>
        ))}
        {lines.length > MAX_LINES && <li>… y {lines.length - MAX_LINES} más</li>}
      </ul>
    </>
  )
}
