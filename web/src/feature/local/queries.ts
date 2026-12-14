// TanStack Query sobre el DISCO: igual que con la API, son datos que viven fuera de React.
//
//   ['local','folder']      carpeta recordada + permiso   (IndexedDB)
//   ['local','files', id]   .html de esa carpeta
//
// ❌ useEffect + useState para leer la carpeta: carga, error y refresco a mano.
// ✅ useQuery; al volver a la pestaña relee solo (archivos creados con otro programa).
// networkMode 'always': no hay red; sin esto, "sin conexión" dejaría las queries en pausa.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ensurePermission,
  forgetFolder,
  listHtmlFiles,
  openDocument,
  pickFolder,
  queryPermission,
  readFolder,
  supportsLocalFolders,
  writeDocument,
  type LocalFolder,
} from './localFolder'

const localKeys = {
  folder: ['local', 'folder'] as const,
  files: (id: number) => ['local', 'files', id] as const,
  permission: (id: number) => ['local', 'permission', id] as const,
}

export function useLocalFolder() {
  return useQuery({ queryKey: localKeys.folder, queryFn: readFolder, enabled: supportsLocalFolders(), networkMode: 'always' })
}

/**
 * Permiso de UNA carpeta: la del documento abierto, que puede no ser ya la elegida.
 * ❌ Usar el de la carpeta elegida: tras «Cambiar carpeta» se habla de una y se escribe en otra.
 */
export function useFolderPermission(folder: LocalFolder | null) {
  return useQuery({
    queryKey: localKeys.permission(folder?.id ?? -1),
    queryFn: () => queryPermission(folder!.handle),
    enabled: folder !== null,
    networkMode: 'always',
  })
}

export function useLocalFiles(folder: LocalFolder | null) {
  return useQuery({
    queryKey: localKeys.files(folder?.id ?? -1),
    queryFn: () => listHtmlFiles(folder!.handle),
    enabled: folder !== null,
    networkMode: 'always',
    retry: false, // carpeta movida o sin permiso: reintentar no lo arregla
  })
}

/** Elegir, dar permiso u olvidar: después se relee lo recordado. */
export function useFolderAction() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (action: { type: 'pick' | 'forget' } | { type: 'allow'; handle: FileSystemDirectoryHandle }) => {
      if (action.type === 'allow') return ensurePermission(action.handle)
      if (action.type === 'forget') return void (await forgetFolder())
      // Cerrar el selector sin elegir rechaza con AbortError: no es un fallo.
      await pickFolder().catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
      })
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['local'] }),
    networkMode: 'always',
  })
}

// Leer un archivo para abrirlo es una ACCIÓN del usuario, sin caché: siempre lo que hay en disco.
export function useOpenLocal() {
  return useMutation({ mutationFn: openDocument, networkMode: 'always' })
}

export function useSaveLocal() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: writeDocument,
    onSuccess: (_written, { folder }) => queryClient.invalidateQueries({ queryKey: localKeys.files(folder.id) }),
    networkMode: 'always',
  })
}
