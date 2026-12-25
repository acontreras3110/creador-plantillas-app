// Datos DUMMY para probar plantillas grandes sin escribir campo por campo.
//
// Función pura, como formModel.ts: FormField[] -> FormValues. El valor se adivina por el
// NOMBRE del comodín (fecha, rut, monto...); si no se reconoce, texto genérico.
import { formName, type FormField, type FormValues } from './formModel'

const DUMMY_ROWS = 3

// Se prueban en orden: gana la primera regla que coincida con la clave.
const RULES: [RegExp, (n: number) => string][] = [
  // Código usado en condiciones {{#ifEquals medio-pago 1}}: un "1" activa esa rama.
  [/medio.?pago/i, () => '1'],
  [/rut/i, (n) => `${11 + (n % 10)}.111.111-1`],
  [/fecha|vigencia/i, () => '15/01/2026'],
  [/e?mail|correo/i, (n) => `prueba${n}@ejemplo.cl`],
  [/fono|telefono|celular/i, () => '+56 9 1111 1111'],
  [/porcentaje|tasa/i, (n) => `${(n % 9) + 1},5 %`],
  [/monto|prima|iva|comision|precio|total|valor/i, (n) => `UF ${(n + 1) * 10},00`],
  [/numero|codigo|^n.?-|poliza$|propuesta|plazo/i, (n) => String(1000 + n)],
]

function dummyValue(key: string, n: number): string {
  const rule = RULES.find(([pattern]) => pattern.test(key))
  return rule ? rule[1](n) : `${key.replace(/[-_.]+/g, ' ')} de prueba ${n + 1}`
}

export function buildDummyValues(fields: FormField[]): FormValues {
  return Object.fromEntries(
    fields.map((f, i) => [
      formName(f.key),
      f.kind === 'value'
        ? dummyValue(f.key, i)
        : Array.from({ length: DUMMY_ROWS }, (_, row) =>
            Object.fromEntries(f.fields.map((name) => [name, dummyValue(name, row)])),
          ),
    ]),
  )
}
