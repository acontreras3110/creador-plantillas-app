// Plantillas en una carpeta del usuario (File System Access API). Funciones async sin React.
//
// - Solo se usa lo que cuelga del handle de la carpeta elegida: no hay rutas, así que no se
//   puede leer fuera de ella. El navegador tampoco revela su ruta completa, solo el nombre.
// - `nombre.html` = EXACTAMENTE el HTML del editor (byte a byte).
// - `nombre.plantilla.json` = lo que no es HTML (nombre, sección, variables label/required).
//   ❌ Meterlo en el HTML (comentario, <meta>): ensucia lo que se renderiza y se sube.
//   ✅ Archivo aparte: sin él el .html sigue abriéndose (todo obligatorio, nombre = archivo).
import type { TemplateInput } from '../templates/api'
import { toPath } from '../templates/folders'

export const supportsLocalFolders = () => 'showDirectoryPicker' in window

/** `id` cambia al elegir carpeta: separa su caché de la anterior (dos pueden llamarse igual). */
export type LocalFolder = { id: number; handle: FileSystemDirectoryHandle }
export type LocalSource = { folder: LocalFolder; fileName: string }
/** `metaText`: el .plantilla.json tal como se leyó o escribió por última vez (null = no había). */
export type LocalDocument = LocalSource & { draft: TemplateInput; metaText: string | null }

const MODE = { mode: 'readwrite' } as const

// ---------- Recordar la carpeta ----------
// ❌ localStorage: solo guarda texto, y un handle no se puede convertir a texto.
// ✅ IndexedDB clona el objeto handle. El PERMISO no se recuerda siempre: se vuelve a pedir.

function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('plantillas-local', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('carpeta')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const transaction = db.transaction('carpeta', mode)
      const request = run(transaction.objectStore('carpeta'))
      transaction.oncomplete = () => {
        db.close()
        resolve(request.result)
      }
      transaction.onabort = () => {
        db.close()
        reject(transaction.error)
      }
    }
  })
}

export async function readFolder(): Promise<(LocalFolder & { permission: PermissionState }) | null> {
  const folder = await inStore<LocalFolder | undefined>('readonly', (store) => store.get('actual'))
  return folder ? { ...folder, permission: await folder.handle.queryPermission(MODE) } : null
}

/** Abre el selector (hay que llamarlo desde un clic). */
export async function pickFolder() {
  const handle = await window.showDirectoryPicker({ id: 'plantillas', ...MODE })
  await inStore('readwrite', (store) => store.put({ id: Date.now(), handle } satisfies LocalFolder, 'actual'))
}

export const forgetFolder = () => inStore('readwrite', (store) => store.delete('actual'))

export const queryPermission = (handle: FileSystemDirectoryHandle) => handle.queryPermission(MODE)

/** Pide permiso si falta (también necesita un clic). */
export async function ensurePermission(handle: FileSystemDirectoryHandle) {
  if ((await handle.queryPermission(MODE)) === 'granted') return
  if ((await handle.requestPermission(MODE)) !== 'granted') throw new Error('Sin permiso para usar la carpeta.')
}

// ---------- Archivos ----------

const metaName = (fileName: string) => fileName.replace(/\.html$/i, '.plantilla.json')

/** Los .html de la carpeta (sin entrar en subcarpetas). */
export async function listHtmlFiles(folder: FileSystemDirectoryHandle): Promise<string[]> {
  const names: string[] = []
  for await (const entry of folder.values()) {
    if (entry.kind === 'file' && /\.html$/i.test(entry.name)) names.push(entry.name)
  }
  return names.sort((a, b) => a.localeCompare(b, 'es'))
}

/** Texto del archivo, o null si no existe. */
async function readText(folder: FileSystemDirectoryHandle, name: string): Promise<string | null> {
  try {
    const file = await (await folder.getFileHandle(name)).getFile()
    // ❌ file.text(): quita el BOM y cambia por "�" lo que no sea UTF-8; al guardar, se perdía.
    // ✅ El BOM se conserva y un archivo en otra codificación se rechaza sin tocarlo.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return null
    if (error instanceof TypeError) throw new Error(`«${name}» no está en UTF-8: no se abre para no estropearlo.`)
    throw error
  }
}

async function writeText(folder: FileSystemDirectoryHandle, name: string, text: string) {
  // createWritable escribe en un temporal y sustituye al cerrar: no quedan archivos a medias.
  const writable = await (await folder.getFileHandle(name, { create: true })).createWritable()
  await writable.write(text)
  await writable.close()
}

type Meta = Pick<TemplateInput, 'name' | 'folder' | 'variables'>

/** El .json lo puede haber editado cualquiera: se toma solo lo que tenga la forma esperada. */
function parseMeta(text: string | null): Partial<Meta> {
  let data: unknown
  try {
    data = JSON.parse(text ?? 'null')
  } catch {
    return {}
  }
  if (typeof data !== 'object' || data === null) return {}
  const { name, folder, variables } = data as Record<string, unknown>
  return {
    name: typeof name === 'string' ? name : undefined,
    folder: typeof folder === 'string' ? folder : undefined,
    variables: Array.isArray(variables)
      ? (variables as Partial<Meta['variables'][number]>[]).flatMap((v) =>
          typeof v?.key === 'string' && typeof v.label === 'string'
            ? [{ key: v.key, label: v.label, required: v.required !== false }]
            : [],
        )
      : undefined,
  }
}

/** Lo que HAY en disco: el .html y, de su .json, lo que se entienda (lo demás, por defecto). */
function toDraft(fileName: string, html: string, metaText: string | null): TemplateInput {
  const meta = parseMeta(metaText)
  return {
    name: meta.name ?? fileName.replace(/\.html$/i, ''),
    folder: toPath(meta.folder ?? ''), // "a > b" escrito a mano: si no, nacería «sin guardar»
    html,
    variables: meta.variables ?? [],
  }
}

export async function openDocument({ folder, fileName }: LocalSource): Promise<LocalDocument> {
  await ensurePermission(folder.handle)
  const html = await readText(folder.handle, fileName)
  if (html === null) throw new Error(`«${fileName}» ya no está en la carpeta.`)
  const metaText = await readText(folder.handle, metaName(fileName)).catch(() => null)
  return { folder, fileName, metaText, draft: toDraft(fileName, html, metaText) }
}

export type WriteRequest = LocalSource & {
  draft: TemplateInput
  /** HTML que había al abrir o guardar por última vez; null = debe ser un archivo NUEVO. */
  expected: string | null
  /** El .json que había entonces (solo cuenta al reescribir un archivo ya abierto). */
  expectedMeta: string | null
  confirm: (message: string) => boolean
}

/**
 * Escribe .html + .json. null = el usuario no quiso pisar el .html y no se escribió nada.
 * `saved` = lo que quedó de verdad en disco: si se conservó el .json, su nombre y variables NO son
 * los del editor y deben seguir «sin guardar».
 * `metaText` es lo que hay que esperar la próxima vez: lo escrito, o lo de antes si se conservó
 * el .json (así el siguiente guardado vuelve a preguntar).
 */
export async function writeDocument({ folder, fileName, draft, expected, expectedMeta, confirm }: WriteRequest) {
  await ensurePermission(folder.handle)
  const current = await readText(folder.handle, fileName).catch(() => '')
  if (expected === null && current !== null) {
    if (!confirm(`Ya existe «${fileName}» en la carpeta. ¿Sobrescribirlo?`)) return null
  } else if (expected !== null && current !== null && current !== expected) {
    if (!confirm(`«${fileName}» cambió en el disco desde que lo abriste. ¿Sobrescribirlo?`)) return null
  }
  // El .json tampoco se pisa sin preguntar si no es de esta app o si cambió fuera de ella.
  const meta = await readText(folder.handle, metaName(fileName)).catch(() => '')
  const question =
    meta === null
      ? null
      : parseMeta(meta).variables === undefined
        ? `Ya existe «${metaName(fileName)}» y no parece de esta app.`
        : expected !== null && meta !== expectedMeta
          ? `«${metaName(fileName)}» (nombre, sección y variables) cambió en el disco desde que lo abriste.`
          : null
  const writeMeta = question === null || confirm(`${question} ¿Sobrescribirlo? Si cancelas, se guarda solo el .html.`)

  await writeText(folder.handle, fileName, draft.html)
  if (writeMeta) {
    const { name, folder: section, variables } = draft
    const text = `${JSON.stringify({ name, folder: section, variables }, null, 2)}\n`
    await writeText(folder.handle, metaName(fileName), text)
    return { metaText: text, saved: draft }
  }
  return { metaText: expectedMeta, saved: toDraft(fileName, draft.html, meta) }
}

/** "Póliza: hogar" -> "Póliza hogar.html". Sin separadores: nunca sale de la carpeta. */
export function htmlFileName(name: string): string {
  const clean = name
    .replace(/\.html$/i, '')
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 120)
  return `${clean || 'plantilla'}.html`
}
