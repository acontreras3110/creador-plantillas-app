// JSON pegado por el usuario -> valores del formulario. Funciones puras (sin React).
//
//   texto ──JSON.parse──▶ { "data": {…}, "formats"?: […] }  (lo de la pestaña «Postman»)
//                         o el objeto de datos directo
//         ──recorrer los CAMPOS DE LA PLANTILLA──▶ FormValues + problemas
//
// 🔑 Se recorren los campos de la plantilla, no las claves del JSON: lo que sobra se ignora solo.
//    ❌ reset(json): entrarían claves ajenas, números donde se espera texto...
//    ✅ El JSON es entrada externa (`unknown`): cada valor se comprueba antes de usarlo.
import { labelFromKey } from '../template/types'
import { buildSchema, formName, type FormField, type FormValues, type ListRow } from './formModel'

// Los mismos límites que la API (api/src/lib/render.ts).
export const MAX_TEXT = 10_000
export const MAX_ROWS = 500

export type ImportProblem = {
  message: string
  /** Campo afectado: el aviso se retira cuando el usuario lo rellena. Sin `path`, queda hasta cerrarlo. */
  path?: [key: string, row?: number, column?: string]
}

export type JsonImport =
  | { ok: true; values: FormValues; problems: ImportProblem[] }
  | { ok: false; error: string }

type JsonObject = Record<string, unknown>

const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v)

// 🔒 Solo propiedades PROPIAS. ❌ data['constructor'] en un JSON sin esa clave devuelve una
//    función heredada de Object.prototype.
const own = (object: JsonObject, key: string): unknown => (Object.hasOwn(object, key) ? object[key] : undefined)

// Un string completo o un número. Los strings se capturan para saltárselos ("N° 1.50" no se toca).
const STRING_OR_NUMBER = /("[^"\\]*(?:\\.[^"\\]*)*")|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g

// ❌ JSON.parse + String(n): 12345678901234567890 -> "12345678901234567000" y 1.50 -> "1.5".
// ✅ Entrecomillar cada número ANTES de parsear: llega el texto tal como se escribió.
//    Solo sirve con un JSON ya validado: ahí, fuera de un string, un dígito es siempre un número.
const quoteNumbers = (json: string) =>
  json.replace(STRING_OR_NUMBER, (match, text: string | undefined) => text ?? `"${match}"`)

export function parseJsonData(text: string, fields: FormField[]): JsonImport {
  let json: unknown
  try {
    const source = text.trim()
    JSON.parse(source) // valida (y da el mensaje de error sobre el texto original)
    json = JSON.parse(quoteNumbers(source))
  } catch (e) {
    return { ok: false, error: `El JSON no es válido: ${e instanceof Error ? e.message : String(e)}` }
  }
  if (!isObject(json)) return { ok: false, error: 'Se esperaba un objeto: { "data": { … } } o { "clave": "valor" }.' }

  // ¿Envoltorio o datos directos? Una variable es texto o lista, NUNCA un objeto: si "data" es
  // un objeto, es el envoltorio, aunque la plantilla tenga una variable llamada "data".
  const wrapped = own(json, 'data')
  const data = isObject(wrapped) ? wrapped : json

  // Un JSON de otra plantilla (o equivocado) vaciaría el formulario: mejor no tocarlo.
  if (!fields.some((field) => Object.hasOwn(data, field.key))) {
    return { ok: false, error: 'Ninguna clave coincide con las variables de la plantilla.' }
  }

  const problems: ImportProblem[] = []

  /** null / ausente -> vacío; número (ya entrecomillado) y booleano -> texto; objeto o arreglo -> mal. */
  const toText = (value: unknown, name: string, path: ImportProblem['path']): string => {
    if (value === undefined || value === null) return ''
    if (typeof value !== 'string' && typeof value !== 'boolean') {
      problems.push({ message: `${name}: tipo incorrecto, se esperaba texto`, path })
      return ''
    }
    const result = String(value)
    if (result.length <= MAX_TEXT) return result
    problems.push({ message: `${name}: se recortó a ${MAX_TEXT} caracteres (límite de la API)` })
    return result.slice(0, MAX_TEXT)
  }

  const values: FormValues = Object.fromEntries(
    fields.map((field) => {
      const value = own(data, field.key) // en el JSON va la clave tal cual, con su punto
      const name = formName(field.key) //  en el formulario, sin punto
      if (field.kind === 'value') return [name, toText(value, field.label, [name])]

      if (value === undefined || value === null) return [name, []]
      if (!Array.isArray(value)) {
        problems.push({ message: `${field.label}: tipo incorrecto, se esperaba una lista`, path: [name] })
        return [name, []]
      }
      if (value.length > MAX_ROWS) {
        problems.push({ message: `${field.label}: solo se cargaron ${MAX_ROWS} filas de ${value.length} (límite de la API)` })
      }
      const rows: ListRow[] = value.slice(0, MAX_ROWS).map((item: unknown, index) => {
        const rowName = `${field.label}, fila ${index + 1}`
        // La fila se conserva vacía: así la numeración coincide con la del JSON.
        if (!isObject(item)) {
          problems.push({ message: `${rowName}: tipo incorrecto, se esperaba un objeto`, path: [name, index] })
        }
        const row = isObject(item) ? item : {}
        return Object.fromEntries(
          field.fields.map((column) => [
            column,
            toText(own(row, column), `${rowName}, ${labelFromKey(column)}`, [name, index, column]),
          ]),
        )
      })
      return [name, rows]
    }),
  )

  return { ok: true, values, problems }
}

// ---------- Estado del formulario respecto a la importación ----------

const hasText = (v: unknown) => typeof v === 'string' && v.trim() !== ''

/** ¿Hay algo escrito? (para pedir confirmación antes de reemplazarlo). */
export function hasData(values: FormValues): boolean {
  return Object.values(values).some((value) =>
    Array.isArray(value) ? value.some((row) => Object.values(row).some(hasText)) : hasText(value),
  )
}

/** Lo que queda por resolver. Las dos listas vacías = la alerta ya no tiene nada que decir. */
export function pendingImport(fields: FormField[], values: FormValues, problems: ImportProblem[]) {
  return {
    missing: missingLines(fields, values),
    problems: problems.filter((p) => !p.path || !isFilled(values, p.path)).map((p) => p.message),
  }
}

// El MISMO esquema que valida el formulario: cada error suyo es un obligatorio que falta.
// Su `path` dice dónde: [variable] o [lista, fila, columna].
function missingLines(fields: FormField[], values: FormValues): string[] {
  const parsed = buildSchema(fields).safeParse(values)
  if (parsed.success) return []
  return parsed.error.issues.map(({ path: [key, row, column] }) => {
    const field = fields.find((f) => formName(f.key) === key)
    const label = field?.label ?? String(key)
    if (row !== undefined) return `${label}, fila ${Number(row) + 1}: ${labelFromKey(String(column))}`
    return field?.kind === 'list' ? `${label}: la lista no tiene filas` : label
  })
}

function isFilled(values: FormValues, [key, row, column]: NonNullable<ImportProblem['path']>): boolean {
  const value = values[key]
  if (!Array.isArray(value)) return hasText(value)
  if (row === undefined) return value.length > 0
  const item = value[row]
  if (!item) return false
  return column === undefined ? Object.values(item).some(hasText) : hasText(item[column])
}
