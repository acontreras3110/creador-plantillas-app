// Modelo del formulario dinámico: TODO se deriva de la plantilla GUARDADA. Funciones puras.
//
//   plantilla (html + variables)
//     ├─ analyzeTemplate(html) -> qué es cada comodín: valor o lista (+ sus campos)
//     ├─ variables de la API   -> etiqueta y obligatoria/opcional
//     ▼
//   FormField[]  ──buildSchema──▶  esquema Zod (validación)
//                ──buildDefaults─▶ valores iniciales de React Hook Form
//
//   valores del formulario ──buildSchema──▶ `data` que recibe la API («Generar PDF» y «Postman»)
//
// ❌ Escribir a mano un esquema por plantilla: hay cientos y cambian.
// ✅ El esquema se CONSTRUYE en runtime a partir de los datos (como harías en el back
//    con un validador generado desde metadata).
import { z } from 'zod'
import { analyzeTemplate } from '../html-template/analyze'
import { labelFromKey } from '../template/types'
import type { Template } from '../templates/api'
import { MAX_ROWS, MAX_TEXT } from './jsonImport'

export type FormField =
  | { kind: 'value'; key: string; label: string; required: boolean }
  | { kind: 'list'; key: string; label: string; required: boolean; fields: string[] }

/** Una fila de una lista ({{#each coberturas}}): { codigo: '...', descripcion: '...' } */
export type ListRow = Record<string, string>
/** Lo que produce el formulario = el objeto de datos que recibirá Handlebars. */
export type FormValues = Record<string, string | ListRow[]>

export function buildFormFields(template: Pick<Template, 'html' | 'variables'>): FormField[] {
  const analysis = analyzeTemplate(template.html)
  if (!analysis.ok) return [] // la API ya rechaza Handlebars inválido; por si acaso
  const meta = new Map(template.variables.map((v) => [v.key, v]))

  return analysis.variables.map((v) => {
    const label = meta.get(v.key)?.label ?? labelFromKey(v.key)
    const required = meta.get(v.key)?.required ?? true
    return v.kind === 'list'
      ? { kind: 'list', key: v.key, label, required, fields: v.fields }
      : { kind: 'value', key: v.key, label, required }
  })
}

// 🔑 RHF lee el punto de un nombre como ruta: register('direccion.calle') crea
//    { direccion: { calle } } y la API espera la clave plana.
//    ❌ register(f.key)  ✅ register(formName(f.key)) y volver al punto antes de enviar.
//    "$" no puede aparecer en una clave, así que la vuelta no es ambigua.
export const formName = (key: string) => key.replaceAll('.', '$')

const fromFormNames = (values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([name, v]) => [name.replaceAll('$', '.'), v]))

// Los mismos límites que la API y la importación de JSON: sin ellos el 422 llegaba mudo.
const trimmedText = (label: string) => z.string().trim().max(MAX_TEXT, `${label}: máximo ${MAX_TEXT} caracteres`)
const requiredText = (label: string) => trimmedText(label).min(1, 'Obligatorio')

// El esquema hace DOS cosas: transforma (recorta espacios, descarta claves de más) y valida.
// `validate: false` deja solo la transformación (ver toPdfData).
export function buildSchema(fields: FormField[], { validate = true } = {}) {
  const text = validate ? requiredText : trimmedText
  const shape: Record<string, z.ZodType> = {}
  for (const f of fields) {
    if (f.kind === 'value') {
      shape[formName(f.key)] = f.required ? text(f.label) : z.string().max(MAX_TEXT, `${f.label}: máximo ${MAX_TEXT} caracteres`)
    } else {
      // Cada fila: todos sus campos obligatorios (si la fila existe, se rellena entera).
      const row = z.object(Object.fromEntries(f.fields.map((name) => [name, text(`${f.label}, ${labelFromKey(name)}`)])))
      const rows = z.array(row).max(MAX_ROWS, `${f.label}: máximo ${MAX_ROWS} filas`)
      shape[formName(f.key)] = validate && f.required ? rows.min(1, 'Agrega al menos una fila') : rows
    }
  }
  // Entra con nombres de formulario y SALE con las claves de la plantilla.
  return z.object(shape).transform(fromFormNames)
}

/**
 * El `data` que enviaría «Generar PDF» con estos valores, aunque falten obligatorios.
 * ❌ Mandar a la pestaña «Postman» los valores en crudo: llevarían espacios que el PDF no lleva.
 * ✅ El MISMO esquema que usa handleSubmit, sin las reglas que rechazan.
 */
export function toPdfData(fields: FormField[], values: FormValues): FormValues {
  const parsed = buildSchema(fields, { validate: false }).safeParse(values)
  return (parsed.success ? parsed.data : fromFormNames(values)) as FormValues
}

/** Obligatorios vacíos con la regla de la API (texto en blanco o lista sin filas): causan un 422. */
export function missingRequired(fields: FormField[], data: FormValues): FormField[] {
  return fields.filter((f) => {
    const value = data[f.key]
    return f.required && (typeof value === 'string' ? value.trim() === '' : !value?.length)
  })
}

export const emptyRow = (fields: string[]): ListRow => Object.fromEntries(fields.map((name) => [name, '']))

export function buildDefaults(fields: FormField[]): FormValues {
  return Object.fromEntries(
    fields.map((f) => [formName(f.key), f.kind === 'value' ? '' : f.required ? [emptyRow(f.fields)] : []]),
  )
}
