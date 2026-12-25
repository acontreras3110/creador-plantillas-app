// Renderiza la plantilla con Handlebars para la VISTA PREVIA.
//
// En vez de datos reales usamos "marcadores": cada {{variable}} se sustituye por una
// etiqueta resaltada con su nombre. Así ves DÓNDE cae cada comodín con el diseño real.
// (En el paso 6 el servidor hará lo mismo con datos reales + Playwright -> PDF.)
import Handlebars from 'handlebars'
import type { DetectedVariable } from './analyze'

// Instancia AISLADA de Handlebars (create()): los helpers de la vista previa no se
// mezclan con los de otras partes de la app.
const hb = Handlebars.create()

// Helper usado por las plantillas existentes: {{#ifEquals a b}}...{{/ifEquals}}.
// En la vista previa NO evaluamos la condición (no hay datos): mostramos TODAS las ramas
// (el "si" y el "si no") recuadradas con su etiqueta, para que se vea qué parte es condicional.
hb.registerHelper('ifEquals', function (this: unknown, a: unknown, b: unknown, options: Handlebars.HelperOptions) {
  const label = `si ${String(a)} = ${hb.escapeExpression(String(b))}`
  const otherwise = options.inverse(this) // "" si no hay {{else}}
  return new hb.SafeString(conditionBox(label, options.fn(this)) + (otherwise ? conditionBox('si no', otherwise) : ''))
})

// Texto suelto -> <span>, para no partir el párrafo; contenido con bloques -> <div>.
function conditionBox(label: string, content: string) {
  const isBlock = /<(address|article|div|h[1-6]|hr|li|ol|p|section|table|tbody|tr|ul)[\s/>]/i.test(content)
  const tag = isBlock ? 'div' : 'span'
  return `<${tag} class="__hb-cond"><span class="__hb-cond-label">${label}</span>${content}</${tag}>`
}

// El marcador es TEXTO con dos caracteres de uso privado; el <mark> se pone después de renderizar,
// cuando ya se sabe si cayó en el texto o dentro de una etiqueta.
// ❌ <mark> directamente: en href="https://x/{{id}}" (o sin comillas) rompía el atributo.
const marker = (text: string) => `\uE000${text}\uE001`

// Comentario | <style>, <script>, <title>, <textarea> enteros | etiqueta | marcador en el texto.
// En una etiqueta, las comillas solo cuentan detrás de "=" (title=d'Or no abre una cadena).
const ATTRIBUTES = String.raw`(?:[^>=]|=\s*"[^"]*"|=\s*'[^']*'|=(?!\s*["']))*`
const PIECES = new RegExp(
  String.raw`<!--[\s\S]*?-->|<(style|script|title|textarea)\b${ATTRIBUTES}>[\s\S]*?<\/\1\s*>|<[a-z/!]${ATTRIBUTES}>|\uE000([^\uE000\uE001]*)\uE001`,
  'gi',
)

function highlight(html: string) {
  return html.replace(PIECES, (piece: string, _raw: string | undefined, name: string | undefined) =>
    name === undefined ? piece.replace(/[\uE000\uE001]/g, '') : `<mark class="__hb-var">${name}</mark>`,
  )
}

/** Datos de ejemplo: cada variable -> marcador; cada lista -> 1 elemento de ejemplo. */
function buildMarkerData(variables: DetectedVariable[]) {
  const data: Record<string, unknown> = {}
  for (const v of variables) {
    // "direccion.calle": Handlebars busca direccion -> calle, así que se anida.
    const parts = v.key.split('.')
    const last = parts.pop()!
    let node = data
    for (const part of parts) {
      if (!Object.hasOwn(node, part) || typeof node[part] !== 'object') node[part] = {}
      node = node[part] as Record<string, unknown>
    }
    node[last] =
      v.kind === 'value'
        ? marker(v.key)
        : [Object.fromEntries(v.fields.map((f) => [f, marker(`${v.key}.${f}`)]))]
  }
  return data
}

// Estilos SOLO de la vista previa (se inyectan en el iframe, no tocan tu plantilla).
const PREVIEW_CSS = `
<style data-preview>
  .__hb-var { background: #ffe58a; color: #5a4300; border-radius: 3px; padding: 0 2px;
              font-family: inherit; font-size: inherit; outline: 1px dashed #c9a400; }
  .__hb-cond { outline: 1px dashed #6b8afd; position: relative; margin-top: 14px; }
  .__hb-cond-label { white-space: nowrap; }
  /* Texto en línea: la etiqueta va delante (posicionada encima, taparía el texto corto). */
  span.__hb-cond { margin-right: 6px; }
  span.__hb-cond > .__hb-cond-label { position: static; margin-right: 3px; }
  .__hb-cond-label { position: absolute; top: -13px; left: 0; font: 10px/1 sans-serif;
                     background: #6b8afd; color: #fff; padding: 1px 4px; border-radius: 2px; }
  .__hb-cond-label .__hb-var { background: transparent; color: #fff; outline: none; }
  /* Convención de las plantillas: elementos que no forman parte del documento impreso. */
  [no-print-layout] { display: none !important; }
</style>`

export type PreviewResult = { ok: true; html: string } | { ok: false; error: string }

export function renderPreview(template: string, variables: DetectedVariable[]): PreviewResult {
  try {
    const render = hb.compile(template)
    const output = highlight(render(buildMarkerData(variables)))
    // Inyectar los estilos de la vista previa al final del <head> (o al principio si no hay).
    const html = output.includes('</head>')
      ? output.replace('</head>', `${PREVIEW_CSS}</head>`)
      : PREVIEW_CSS + output
    return { ok: true, html }
  } catch (e) {
    // Helper desconocido, bloque sin cerrar...
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
