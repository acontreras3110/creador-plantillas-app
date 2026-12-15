// Hooks de TanStack Query para plantillas: aquí vive el ESTADO DEL SERVIDOR.
//
//   useTemplates()       GET lista   -> caché ['templates', 'list']
//   useTemplate(id)      GET detalle -> caché ['templates', 'detail', id]
//   useSaveTemplate()    POST (nuevo) o PUT (existente)
//   useDeleteTemplate()  DELETE
//   useTemplatePreview() POST /render -> caché ['templates', 'preview', id, updatedAt, datos]
//   useGeneratePdf()     POST /pdf    -> mutación cancelable
//
// 🔑 Query keys en UN sitio (fábrica `templateKeys`): así invalidar ['templates'] marca
//    como viejas TODAS las queries de plantillas (prefijo), y nunca se escribe mal una clave.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import {
  createTemplate,
  deleteTemplate,
  generateDocumentPdf,
  generatePdf,
  getTemplate,
  listTemplates,
  renderDocument,
  renderTemplate,
  updateTemplate,
  type Template,
  type RenderInput,
  type TemplateInput,
} from './api'
import type { FillSource } from '../fill/fillSource'

export const templateKeys = {
  all: ['templates'] as const,
  list: () => [...templateKeys.all, 'list'] as const,
  detail: (id: number) => [...templateKeys.all, 'detail', id] as const,
  // 🔑 La key lleva TODO lo que cambia el resultado: plantilla, versión y datos.
  // Archivo local: sin id; la versión (única por apertura y guardado) ya identifica su contenido.
  preview: (id: number | null, version: string, dataJson: string) =>
    [...templateKeys.all, 'preview', id ?? 'local', version, dataJson] as const,
}

export function useTemplates() {
  return useQuery({ queryKey: templateKeys.list(), queryFn: listTemplates })
}

/**
 * `id === null` = plantilla nueva: no hay nada que pedir.
 * ❌ if (id !== null) useQuery(...)  -> hook condicional: rompe las reglas de los hooks.
 * ✅ useQuery SIEMPRE, con `enabled: false` cuando no hay id (la query queda "en espera").
 */
export function useTemplate(id: number | null) {
  return useQuery({
    queryKey: templateKeys.detail(id ?? -1),
    queryFn: () => getTemplate(id!),
    enabled: id !== null,
    // Una plantilla abierta en el editor NO debe recargarse sola al volver a la pestaña:
    // pisaría lo que estás editando. Se refresca solo cuando la guardamos nosotros.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

export type SaveVariables = { id: number | null; input: TemplateInput }

export function useSaveTemplate() {
  const queryClient = useQueryClient()
  return useMutation({
    // Un solo "guardar": decide POST o PUT según haya id.
    mutationFn: ({ id, input }: SaveVariables) => (id === null ? createTemplate(input) : updateTemplate(id, input)),
    onSuccess: (saved: Template) => {
      // 1. Detalle: ya tenemos la respuesta -> escribirla en la caché (sin otra petición GET).
      queryClient.setQueryData(templateKeys.detail(saved.id), saved)
      // 2. Lista: cambió el nombre/fecha/orden -> marcarla vieja; se recarga sola si se ve.
      return queryClient.invalidateQueries({ queryKey: templateKeys.list() })
    },
  })
}

export function useDeleteTemplate() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteTemplate,
    onSuccess: (_void, id) => {
      queryClient.removeQueries({ queryKey: templateKeys.detail(id) })
      return queryClient.invalidateQueries({ queryKey: templateKeys.list() })
    },
  })
}

/**
 * Vista previa en vivo. Es un POST, pero conceptualmente es una LECTURA: mismos datos ->
 * mismo HTML, sin efectos en el servidor. Por eso useQuery (decide la intención, no el verbo).
 *
 * 🔑 Cancelación AUTOMÁTICA: TanStack Query crea un AbortController por petición y entrega
 *    `signal` a la queryFn. Si la key cambia (el usuario siguió escribiendo) y nadie observa ya
 *    la petición vieja, la ABORTA. Solo ocurre si la queryFn usa `signal`.
 *    ❌ useEffect + fetch: la respuesta vieja puede llegar después de la nueva y pisarla.
 *    ✅ Cada respuesta se guarda bajo SU key: es imposible mezclarlas.
 *
 * `dataJson` = los datos del formulario serializados (string: fácil de comparar y "debouncear").
 */
export function useTemplatePreview(source: FillSource, dataJson: string, enabled: boolean) {
  return useQuery({
    queryKey: templateKeys.preview(source.id, source.version, dataJson),
    queryFn: ({ signal }) => {
      const data = JSON.parse(dataJson) as RenderInput['data']
      return source.id === null ? renderDocument(source, data, signal) : renderTemplate(source.id, data, signal)
    },
    enabled, // false = la vista previa no se ve: no pedir nada
    // Key nueva = query sin datos. Sin esto, el iframe desaparecería en cada pausa (parpadeo).
    // ✅ Mientras llega la nueva, `data` sigue siendo la anterior (isPlaceholderData = true).
    placeholderData: keepPreviousData,
    staleTime: Infinity, // el mismo input siempre da lo mismo: no hace falta refrescar
    gcTime: 30_000, // cada pausa al escribir crea una entrada: no acumularlas 5 min (defecto)
    retry: false, // un 422 fallaría igual 3 veces; y la siguiente tecla ya reintenta
    refetchOnWindowFocus: false,
  })
}

// `source` queda en `variables`: así se sabe de qué versión es el resultado.
// `requestedAt` identifica ESTE resultado (lo usa «Guardar» para no subirlo dos veces).
type PdfVariables = { source: FillSource; data: RenderInput['data']; signal: AbortSignal; requestedAt: number }

/**
 * Generar PDF: es una MUTACIÓN aunque no cambie datos en el servidor.
 * useQuery es para LEER algo identificado por una key (se cachea, se refresca solo).
 * Esto es una ACCIÓN que dispara el usuario con un botón -> useMutation (nada de caché
 * ni reintentos automáticos: no queremos 3 PDFs por un error).
 *
 * 🔑 Cancelación MANUAL: a diferencia de useQuery, useMutation NO entrega `signal`.
 *    El AbortController lo creamos nosotros, uno POR PETICIÓN (uno abortado no se reutiliza).
 *    Va en useRef: debe sobrevivir entre renders y cambiarlo no debe re-renderizar.
 *    ❌ const controller = new AbortController() en el cuerpo del hook: uno nuevo en cada
 *       render; «Cancelar» abortaría uno que no es el de la petición en curso.
 *    ❌ useState(controller): re-render sin motivo (nada en pantalla depende de él).
 */
export function useGeneratePdf() {
  const controllerRef = useRef<AbortController | null>(null)
  const mutation = useMutation({
    mutationFn: ({ source, data, signal }: PdfVariables) =>
      source.id === null ? generateDocumentPdf(source, data, signal) : generatePdf(source.id, data, signal),
  })

  // Si el componente se desmonta (se abre otra plantilla), la petición ya no le sirve a nadie.
  // StrictMode (dev) monta-limpia-monta: aquí es inocuo porque al montar no hay petición
  // (se lanzan desde un clic, nunca desde un efecto).
  useEffect(() => () => controllerRef.current?.abort(), [])

  const generate = (source: FillSource, data: RenderInput['data']) => {
    controllerRef.current?.abort() // por si quedara una anterior en vuelo
    const controller = new AbortController()
    controllerRef.current = controller
    // useMutation solo refleja la ÚLTIMA llamada a mutate: aunque la abortada falle después,
    // no pisa el estado de la nueva.
    mutation.mutate({ source, data, signal: controller.signal, requestedAt: Date.now() })
  }

  const cancel = () => controllerRef.current?.abort()

  // Cancelar hace RECHAZAR la promesa, así que para useMutation es un "error".
  // DERIVADO (sin otro useState): si la señal de la última petición está abortada, no es un fallo.
  const isCancelled = mutation.isError && mutation.variables.signal.aborted

  return {
    generate,
    cancel,
    isCancelled,
    isPending: mutation.isPending,
    error: isCancelled ? null : mutation.error,
    data: mutation.data,
    /** Versión de la plantilla con la que se pidió el último PDF. */
    version: mutation.variables?.source.version,
    /** Nombre y momento de la petición del último PDF. */
    name: mutation.variables?.source.name,
    requestedAt: mutation.variables?.requestedAt,
  }
}
