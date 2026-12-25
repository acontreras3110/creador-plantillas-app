import { describe, expect, it } from 'vitest'
import { buildDefaults, buildSchema, toPdfData, type FormField } from './formModel'
import { MAX_ROWS, MAX_TEXT, parseJsonData } from './jsonImport'

const fields: FormField[] = [
  { kind: 'value', key: 'nombre', label: 'Nombre', required: true },
  { kind: 'value', key: 'nota', label: 'Nota', required: false },
  { kind: 'list', key: 'cob', label: 'Coberturas', required: true, fields: ['codigo'] },
]
const ok = { nombre: 'a', nota: '', cob: [{ codigo: 'x' }] }

describe('buildSchema', () => {
  it('acepta datos válidos y recorta espacios', () => {
    const r = buildSchema(fields).safeParse({ ...ok, nombre: '  a  ' })
    expect(r.success && r.data.nombre).toBe('a')
  })

  it('obligatorios: texto vacío y lista sin filas', () => {
    const r = buildSchema(fields).safeParse({ nombre: ' ', nota: '', cob: [] })
    expect(r.success).toBe(false)
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(['nombre', 'cob'])
  })

  it('límite de texto (obligatorio, opcional y celda)', () => {
    const long = 'a'.repeat(MAX_TEXT + 1)
    expect(buildSchema(fields).safeParse({ ...ok, nombre: long }).success).toBe(false)
    expect(buildSchema(fields).safeParse({ ...ok, nota: long }).success).toBe(false)
    expect(buildSchema(fields).safeParse({ ...ok, cob: [{ codigo: long }] }).success).toBe(false)
    expect(buildSchema(fields).safeParse({ ...ok, nombre: 'a'.repeat(MAX_TEXT) }).success).toBe(true)
  })

  it('límite de filas, también sin validate', () => {
    const rows = Array.from({ length: MAX_ROWS + 1 }, () => ({ codigo: 'x' }))
    expect(buildSchema(fields).safeParse({ ...ok, cob: rows }).success).toBe(false)
    expect(buildSchema(fields, { validate: false }).safeParse({ ...ok, cob: rows }).success).toBe(false)
  })
})

describe('claves con punto', () => {
  const dotted: FormField[] = [{ kind: 'value', key: 'direccion.calle', label: 'Calle', required: true }]

  it('el formulario no usa el punto y a la API llega la clave tal cual', () => {
    expect(buildDefaults(dotted)).toEqual({ direccion$calle: '' })
    const r = buildSchema(dotted).safeParse({ direccion$calle: ' Sur ' })
    expect(r.success && r.data).toEqual({ 'direccion.calle': 'Sur' })
    expect(toPdfData(dotted, { direccion$calle: '' })).toEqual({ 'direccion.calle': '' })
  })

  it('importa JSON con la clave con punto', () => {
    const r = parseJsonData('{"direccion.calle":"Sur"}', dotted)
    expect(r.ok && r.values).toEqual({ direccion$calle: 'Sur' })
  })
})

describe('parseJsonData', () => {
  it('lee el envoltorio data, conserva números tal cual y descarta claves ajenas', () => {
    const r = parseJsonData('{"data":{"nombre":"Ana","nota":1.50,"cob":[{"codigo":12345678901234567890}],"otra":1}}', fields)
    expect(r).toEqual({
      ok: true,
      values: { nombre: 'Ana', nota: '1.50', cob: [{ codigo: '12345678901234567890' }] },
      problems: [],
    })
  })

  it('errores: JSON inválido y sin claves coincidentes', () => {
    expect(parseJsonData('{', fields).ok).toBe(false)
    expect(parseJsonData('{"x":1}', fields).ok).toBe(false)
  })

  it('recorta texto largo y avisa; tipo incorrecto avisa', () => {
    const r = parseJsonData(JSON.stringify({ nombre: 'a'.repeat(MAX_TEXT + 1), cob: 'x' }), fields)
    expect(r.ok && r.problems).toHaveLength(2)
    expect(r.ok && (r.values.nombre as string).length).toBe(MAX_TEXT)
  })
})
