// Estado del servidor de «Mis PDF» (S3) con TanStack Query.
//
//   useSavedPdfs()   list    -> caché ['pdfs', 'list']
//   useSavePdf()     upload  -> invalida la lista
//   useDeletePdf()   remove  -> invalida la lista
//   useOpenPdf()     URL firmada (acción de un clic: mutación, no se cachea porque caduca)
//
// La caché ya es de UN usuario: AuthGate crea un QueryClient por sesión.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { pdfBlob } from '../fill/pdfBlob'
import { base64Bytes, listPdfs, MAX_SAVED_PDF_BYTES, PdfTooLargeError, pdfUrl, removePdf, uploadPdf, type SavedPdf } from './api'

export const pdfKeys = {
  list: () => ['pdfs', 'list'] as const,
}

/** `enabled` false = no pedir. Al volver a true (abrir la pestaña) los datos viejos se refrescan. */
export function useSavedPdfs(enabled: boolean) {
  return useQuery({ queryKey: pdfKeys.list(), queryFn: listPdfs, enabled })
}

export type SavePdfInput = { fileName: string; base64: string }

export function useSavePdf() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ fileName, base64 }: SavePdfInput) => {
      // Antes de crear el Blob y de subir: así un PDF enorme no gasta memoria ni red.
      if (base64Bytes(base64) > MAX_SAVED_PDF_BYTES) return Promise.reject(new PdfTooLargeError())
      return uploadPdf(fileName, pdfBlob(base64))
    },
    // Devolver la promesa: isPending dura hasta que la lista ya trae el PDF nuevo.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pdfKeys.list() }),
  })
}

export function useDeletePdf() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: removePdf,
    // La fila sigue en «Borrando…» hasta que la lista nueva la quita.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: pdfKeys.list() }),
  })
}

type OpenPdfInput = { pdf: SavedPdf; download: boolean; tab: Window | null }

/**
 * La URL firmada se pide al hacer clic. `tab` es la pestaña en blanco abierta EN el clic:
 * ❌ window.open después del await: el navegador ya no lo ve como respuesta al usuario y lo bloquea.
 */
export function useOpenPdf() {
  return useMutation({
    mutationFn: async ({ pdf, download, tab }: OpenPdfInput) => {
      try {
        const url = await pdfUrl(pdf, download)
        if (download) {
          // Content-Disposition: attachment -> se descarga sin salir de la app.
          const link = document.createElement('a')
          link.href = url
          link.click()
        } else if (tab) {
          tab.location.replace(url)
        }
      } catch (error) {
        tab?.close()
        throw error
      }
    },
  })
}
