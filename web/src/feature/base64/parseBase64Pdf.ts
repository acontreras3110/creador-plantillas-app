// Texto pegado -> Base64 limpio de un PDF. Función pura: sin React ni DOM.
//
// Acepta:
//   - el Base64 solo (con o sin saltos de línea o comillas);
//   - `data:application/pdf;base64,....`;
//   - la respuesta JSON de POST /api/templates/{id}/pdf (usa `pdfBase64`).

/** Unos 22 MB de PDF. Más que eso congela la pestaña al decodificar. */
export const MAX_CHARS = 30_000_000

const TAIL_CHARS = 100_000

export type ParsedPdf = { ok: true; base64: string } | { ok: false; error: string }

const fail = (error: string): ParsedPdf => ({ ok: false, error })

export function parseBase64Pdf(input: string): ParsedPdf {
  if (input.length > MAX_CHARS) return fail('El texto es demasiado grande (máximo unos 22 MB de PDF).')

  let text = input.trim()
  if (!text) return fail('Pega un Base64 o elige un archivo.')

  // JSON de la API (objeto) o un string JSON entre comillas, como se copia a veces de Postman.
  if (text.startsWith('{') || text.startsWith('"')) {
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return fail('El JSON está incompleto o mal escrito.')
    }
    if (typeof json === 'string') {
      text = json.trim()
    } else if (json && typeof json === 'object' && 'pdfBase64' in json && typeof json.pdfBase64 === 'string') {
      text = json.pdfBase64
    } else {
      return fail('El JSON no trae el campo "pdfBase64".')
    }
  }

  const base64 = text
    .replace(/^data:[^,]*;base64,/i, '')
    // Saltos de línea y también caracteres invisibles (ancho cero) que se cuelan al copiar de Teams o la web.
    .replace(/[\s​-‍⁠]+/g, '')
    // Base64 «URL-safe» (Python urlsafe_b64encode, JWT): mismo dato con - y _ en vez de + y /.
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1) {
    return fail('El texto no es un Base64 válido (¿se copió incompleto?).')
  }

  // Solo se decodifica el principio para comprobar la cabecera (1364 caracteres = 1023 bytes).
  let head: string
  try {
    head = atob(base64.slice(0, 1364))
  } catch {
    return fail('El texto no es un Base64 válido (¿se copió incompleto?).')
  }
  if (!head.includes('%PDF-')) return fail('El Base64 es válido, pero lo que contiene no es un PDF.')

  // Un copiado a medias conserva la cabecera: el final de un PDF completo trae `%%EOF`.
  // Se empieza en un múltiplo de 4 para no decodificar desfasado. La ventana es amplia (~75 KB)
  // porque algunos escáneres y correos añaden relleno DESPUÉS del %%EOF y el PDF sigue siendo válido.
  let tail: string
  try {
    tail = atob(base64.slice(Math.max(0, Math.floor((base64.length - TAIL_CHARS) / 4) * 4)))
  } catch {
    return fail('El texto no es un Base64 válido (¿se copió incompleto?).')
  }
  if (!tail.includes('%%EOF')) return fail('El PDF está incompleto (¿se copió solo una parte del Base64?).')

  return { ok: true, base64 }
}
