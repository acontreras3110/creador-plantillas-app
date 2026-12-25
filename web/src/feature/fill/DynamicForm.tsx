// Formulario generado desde los comodines de la plantilla guardada.
//
// 🔑 React Hook Form = inputs NO CONTROLADOS.
//   ❌ useState por campo (value + onChange): con 40 campos, cada tecla re-renderiza el
//      formulario entero.
//   ✅ register(name): RHF guarda una ref al <input> y lee su valor del DOM cuando hace
//      falta (validar, enviar). Escribir NO re-renderiza el formulario.
//   (Es la misma idea que el editor de Diseño: el DOM guarda el estado, React lo consulta.)
//
// Validación: esquema Zod generado en runtime + zodResolver.
//   mode 'onTouched': valida un campo al salir de él y, desde entonces, en cada tecla.
import { useState } from 'react'
import type { UseFormReturn } from 'react-hook-form'
import { buildDummyValues } from './dummyData'
import { FillFromJsonDialog } from './FillFromJsonDialog'
import { formName, type FormField, type FormValues } from './formModel'
import { ImportAlert } from './ImportAlert'
import { hasData, type ImportProblem, type JsonImport } from './jsonImport'
import { ListField } from './ListField'
import { Icon } from '../../lib/Icon'
import { plural } from '../../lib/plural'

type DynamicFormProps = {
  // El useForm lo crea el PADRE (useTemplateForm): así la vista previa puede observar los
  // mismos valores. Este componente solo pinta los campos.
  form: UseFormReturn<FormValues>
  fields: FormField[]
  onSubmit: (values: FormValues) => void
  submitLabel?: string
  submitting?: boolean // el padre está procesando el envío (p. ej. generando el PDF)
  onCancel?: () => void // si se pasa, se muestra «Cancelar» mientras `submitting`
}

export function DynamicForm({
  form,
  fields,
  onSubmit,
  submitLabel = 'Enviar',
  submitting = false,
  onCancel,
}: DynamicFormProps) {
  const {
    register,
    control,
    handleSubmit,
    reset,
    trigger,
    getValues,
    formState: { errors, isSubmitted, isValid },
  } = form

  const errorCount = Object.keys(errors).length
  // null = no hay alerta de importación. Antes del `return` de abajo: es un hook.
  const [importProblems, setImportProblems] = useState<ImportProblem[] | null>(null)

  if (fields.length === 0) return <p className="muted">La plantilla no tiene variables: no hay nada que rellenar.</p>

  // reset(valores) reemplaza TODO el formulario de una vez (también las filas de las listas)
  // y la vista previa se entera por useWatch.
  // ❌ setValue campo por campo: 40 llamadas y las listas habría que ampliarlas aparte.
  // keepDefaultValues: los datos dummy NO pasan a ser los iniciales; «Limpiar» sigue vaciando.
  const fillDummy = () => {
    reset(buildDummyValues(fields), { keepDefaultValues: true })
    setImportProblems(null)
  }

  const fillFromJson = ({ values, problems }: Extract<JsonImport, { ok: true }>) => {
    // getValues(): lectura puntual en el evento, sin suscribirse (no re-renderiza).
    if (hasData(getValues()) && !window.confirm('El formulario ya tiene datos. ¿Reemplazarlos con los del JSON?')) {
      return false
    }
    reset(values, { keepDefaultValues: true })
    setImportProblems(problems)
    // reset borra los errores; trigger() valida todo YA y marca los campos que faltan sin
    // esperar a que el usuario pase por ellos.
    void trigger()
    return true
  }

  const clear = () => {
    reset()
    setImportProblems(null)
  }

  return (
    // handleSubmit(fn): previene el submit del navegador, valida con Zod y SOLO llama a fn
    // si todo es válido (con los datos ya parseados: strings recortados por .trim()).
    <form className="dynamic-form" onSubmit={handleSubmit(onSubmit)} noValidate>
      {/* Arriba: en formularios largos se ve sin hacer scroll. */}
      <div className="form-actions form-tools" role="group" aria-label="Rellenado rápido">
        <button type="button" onClick={fillDummy}>
          <Icon name="dice" /> Rellenar con datos de prueba
        </button>
        <FillFromJsonDialog fields={fields} onFill={fillFromJson} />
      </div>
      <ImportAlert
        control={control}
        fields={fields}
        problems={importProblems}
        onClose={() => setImportProblems(null)}
      />

      <div className="form-grid">
        {fields
          .filter((f) => f.kind === 'value')
          .map((f) => {
            const error = (errors[formName(f.key)] as { message?: string } | undefined)?.message
            return (
              <label key={f.key} className="form-field">
                <span>
                  {f.label} {f.required && <span className="req">*</span>}
                </span>
                <input {...register(formName(f.key))} aria-invalid={!!error} placeholder={`{{${f.key}}}`} />
                {error && <small className="error">{error}</small>}
              </label>
            )
          })}
      </div>

      {fields.map((f) =>
        f.kind === 'list' ? (
          <ListField key={f.key} field={f} control={control} register={register} errors={errors} />
        ) : null,
      )}

      <div className="form-actions form-submit">
        <button type="submit" className="primary" disabled={submitting}>
          {submitLabel}
        </button>
        {submitting && onCancel && (
          // type="button": sin él, un botón dentro de un <form> ENVÍA el formulario.
          <button type="button" onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button type="button" onClick={clear}>
          Limpiar
        </button>
        {isSubmitted && !isValid && errorCount > 0 && (
          <span className="error"><Icon name="warning" /> {plural(errorCount, 'campo')} con errores</span>
        )}
      </div>
    </form>
  )
}
