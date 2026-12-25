// De DÓNDE sale la plantilla que se rellena: la base (hay `id`) o un archivo local (no lo hay).
// En los dos casos es la versión GUARDADA; lo que se está editando no llega aquí.
import { analyzeTemplate } from '../html-template/analyze'
import type { LocalDocument } from '../local/localFolder'
import { labelFromKey, VARIABLE_KEY_REGEX } from '../template/types'
import type { Template, TemplateInput } from '../templates/api'

export type FillSource = {
  id: number | null // null = archivo local: la plantilla viaja en cada petición
  version: string //    cambia al guardar: regenera el formulario y separa la caché de la vista previa
  name: string
  html: string
  variables: TemplateInput['variables']
  problem: string | null // por qué no se puede rellenar (entonces no se llama a la API)
}

export const databaseSource = ({ id, updatedAt, name, html, variables }: Template): FillSource => ({
  id,
  version: updatedAt,
  name,
  html,
  variables,
  problem: null, // lo guardado en la base ya pasó la validación de la API
})

// Los mismos límites que la API (api/src/lib/schemas.ts): allí un fallo es un «Datos inválidos» mudo.
const MAX_VARIABLES = 200
const MAX_LABEL = 100

// ❌ {{#each items}}{{cliente.nombre}}{{/each}}: RHF lee el punto como objeto anidado y la API
//    rechaza la plantilla (422). ✅ Se avisa antes de guardar/generar.
function problemOf(keys: string[], dotted: string[] = []) {
  if (dotted.length)
    return `Campo con punto dentro de una lista: ${dotted.map((k) => `{{${k}}}`).join(', ')}. Usa un nombre sin punto, o {{../clave}} para una variable de fuera de la lista.`
  const invalid = keys.filter((key) => !VARIABLE_KEY_REGEX.test(key))
  if (invalid.length)
    return `Nombre de variable no válido: ${invalid.map((k) => `{{${k}}}`).join(', ')}. Debe empezar por letra y usar solo letras sin acentos, números, _ o -, con puntos entre palabras (máx. 50).`
  // {{a}} y {{a.b}} a la vez: `a` no puede ser texto y objeto (la API responde 422).
  const clash = keys.find((key) => keys.some((other) => other.startsWith(`${key}.`)))
  if (clash) return `No se pueden usar a la vez {{${clash}}} y {{${clash}.…}}: cambia el nombre de una.`
  if (keys.length > MAX_VARIABLES)
    return `Demasiadas variables (${keys.length}; máximo ${MAX_VARIABLES}). La primera que sobra es {{${keys[MAX_VARIABLES]}}}.`
  return null
}

/**
 * ❌ Mandar las variables del .plantilla.json tal cual: puede faltar el archivo o estar atrasado
 *    y la API respondería 422 «variables sin definir».
 * ✅ Las que USA el html, con la etiqueta y el «obligatoria» del .json cuando existen.
 * Etiqueta vacía o demasiado larga en el .json: se completa o se recorta.
 */
export function localSource({ fileName, draft }: LocalDocument, version: string): FillSource {
  const analysis = analyzeTemplate(draft.html)
  const meta = new Map(draft.variables.map((v) => [v.key, v]))
  const detected = analysis.ok ? analysis.variables : []
  return {
    id: null,
    version,
    // La API exige un nombre de 1 a 150 caracteres (da nombre al PDF).
    name: (draft.name.trim() || fileName.replace(/\.html$/i, '')).slice(0, 150),
    html: draft.html,
    variables: detected.map((v) => ({
      key: v.key,
      label: (meta.get(v.key)?.label.trim() || labelFromKey(v.key)).slice(0, MAX_LABEL),
      required: meta.get(v.key)?.required ?? true,
    })),
    problem: analysis.ok ? problemOf(
          detected.map((v) => v.key),
          detected.flatMap((v) => (v.kind === 'list' ? v.fields.filter((f) => f.includes('.')) : [])),
        ) : analysis.error,
  }
}
