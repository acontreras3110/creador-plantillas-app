import { describe, expect, it } from 'vitest'
import { analyzeTemplate } from './analyze'

const vars = (html: string) => {
  const r = analyzeTemplate(html)
  if (!r.ok) throw new Error(r.error)
  return r.variables
}

describe('analyzeTemplate', () => {
  it('valores, if, helpers y claves con guion', () => {
    expect(vars('{{asegurado}} {{#if monto-asegurado}}x{{/if}} {{#ifEquals medio-pago 1}}y{{/ifEquals}}')).toEqual([
      { kind: 'value', key: 'asegurado' },
      { kind: 'value', key: 'monto-asegurado' },
      { kind: 'value', key: 'medio-pago' },
    ])
  })

  it('lista con this.x, campo suelto, @index y {{this}}', () => {
    expect(vars('{{#each coberturas}}{{this.codigo}} {{descripcion}} {{@index}} {{this}}{{/each}}')).toEqual([
      { kind: 'list', key: 'coberturas', fields: ['codigo', 'descripcion'] },
    ])
  })

  it('el each manda sobre un if previo', () => {
    expect(vars('{{#if cob}}{{#each cob}}{{this.a}}{{/each}}{{/if}}')).toEqual([{ kind: 'list', key: 'cob', fields: ['a'] }])
  })

  it('{{../cliente}} y {{../../x}} dentro de un each son de primer nivel', () => {
    expect(vars('{{#each lista}}{{this.a}} {{../cliente}} {{../../x}}{{/each}}')).toEqual([
      { kind: 'list', key: 'lista', fields: ['a'] },
      { kind: 'value', key: 'cliente' },
      { kind: 'value', key: 'x' },
    ])
  })

  it('campo con punto en una lista se conserva con el punto', () => {
    expect(vars('{{#each items}}{{cliente.nombre}}{{/each}}')).toEqual([{ kind: 'list', key: 'items', fields: ['cliente.nombre'] }])
  })

  it('Handlebars inválido -> error', () => {
    expect(analyzeTemplate('{{#if x}}').ok).toBe(false)
  })
})
