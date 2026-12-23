// Llamadas a S3 (Amplify Storage) DESDE EL NAVEGADOR: la API no interviene.
//
//   navegador --identityId + credenciales temporales (Cognito)--> S3  pdfs/{identityId}/...
//
// 🔑 El aislamiento lo impone IAM (amplify/storage/resource.ts), no este código: cambiar el
//    identityId en DevTools devuelve AccessDenied.
import { getUrl, list, remove, uploadData } from 'aws-amplify/storage'
import { log } from '../../lib/logger'
import { attachmentHeader, displayName } from './names'

export type SavedPdf = {
  path: string // key completa en S3
  fileName: string
  name: string // el de la plantilla
  savedAt: Date | undefined
  size: number | undefined
}

// El identityId lo pone Amplify al hacer la petición: nunca se guarda en estado.
const folder = ({ identityId }: { identityId?: string }) => `pdfs/${identityId}/`

/** Registra qué falló (solo el nombre del error: nunca rutas, que llevan el nombre) y RELANZA. */
async function logged<T>(fn: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    log.error(fn, 'Petición a S3 fallida', { errName: error instanceof Error ? error.name : typeof error })
    throw error
  }
}

export const listPdfs = () =>
  logged('pdfs.list', async (): Promise<SavedPdf[]> => {
    // listAll: sigue la paginación de S3 (1000 por página).
    const { items } = await list({ path: folder, options: { listAll: true } })
    return items
      .map(({ path, lastModified, size }) => {
        const fileName = path.slice(path.lastIndexOf('/') + 1)
        return { path, fileName, name: displayName(fileName), savedAt: lastModified, size }
      })
      .sort((a, b) => (b.savedAt?.getTime() ?? 0) - (a.savedAt?.getTime() ?? 0))
  })

export const MAX_SAVED_PDF_BYTES = 25 * 1024 * 1024

/** Error con mensaje legible para el usuario (el `name` propio es lo único que registra `logged`). */
export class PdfTooLargeError extends Error {
  constructor() {
    super('El PDF supera 25 MB y no se puede guardar.')
    this.name = 'PdfTooLargeError'
  }
}

/** Bytes del PDF a partir de su base64, sin decodificarlo ni crear el Blob. */
export const base64Bytes = (base64: string) => Math.floor((base64.length * 3) / 4)

export const uploadPdf = (fileName: string, blob: Blob) =>
  logged('pdfs.upload', async () => {
    // uploadData devuelve una TAREA (con cancel/pause): la promesa es `.result`.
    // ❌ await uploadData(...): no espera a la subida y los errores se pierden.
    await uploadData({
      path: (input) => `${folder(input)}${fileName}`,
      data: blob,
      options: { contentType: 'application/pdf' }, // con él, «Ver» lo abre en vez de descargarlo
    }).result
  })

export const removePdf = (path: string) =>
  logged('pdfs.remove', async () => {
    await remove({ path })
  })

/** URL firmada: quien la tenga puede leer ese PDF durante 5 minutos. Se pide en cada clic. */
export const pdfUrl = (pdf: SavedPdf, download: boolean) =>
  logged('pdfs.url', async () => {
    const { url } = await getUrl({
      path: pdf.path,
      options: {
        expiresIn: 300,
        validateObjectExistence: true, // si ya se borró, error aquí y no un XML de S3 en la pestaña
        contentDisposition: download ? attachmentHeader(pdf.name) : 'inline',
      },
    })
    return url.toString()
  })
