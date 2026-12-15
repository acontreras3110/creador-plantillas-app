// Punto único para llamar a la API: URL base + errores HTTP -> throw.
// (fetch NO lanza con 4xx/5xx; hay que mirar res.ok.)
//
// 🔑 Por ser el único punto, aquí se REGISTRA todo lo que va mal (fallida, cancelada, API caída).
// ❌ Un console.log en cada componente o un useEffect que mire `query.error`: se olvida alguno
//    y StrictMode o los re-renders duplican líneas.
// ✅ Donde ocurre la petición: una línea por petición, la pinte quien la pinte.
import { fetchAuthSession } from 'aws-amplify/auth'
import { authEnabled } from '../feature/auth/config'
import { log } from '../lib/logger'

// Sin la barra final: la Function URL de Lambda se copia con ella y quedaría «//api/…».
export const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status: number
  /** Id que la API pone en X-Request-Id: con él se busca la línea en sus logs. */
  readonly requestId: string | undefined

  constructor(status: number, message: string, requestId?: string) {
    // El código va DENTRO del mensaje: todos los sitios que ya pintan `error.message` lo muestran.
    super(requestId ? `${message} (código ${requestId})` : message)
    this.status = status
    this.requestId = requestId
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')

  const start = performance.now()
  // Solo método, ruta y duración: nunca el cuerpo (son los datos del formulario).
  const fields = () => ({
    method: init.method ?? 'GET',
    path: path.split('?')[0],
    ms: Math.round(performance.now() - start),
  })
  let requestId: string | undefined

  try {
    // Token en CADA petición: `fetchAuthSession` da el guardado y lo renueva si ha caducado.
    // ❌ Guardarlo en una variable o en estado al entrar: caduca en 1 h y queda el viejo.
    if (authEnabled) {
      const token = (await fetchAuthSession()).tokens?.accessToken.toString()
      if (token) headers.set('Authorization', `Bearer ${token}`)
    }
    const res = await fetch(`${API_URL}${path}`, { ...init, headers })
    // Solo se puede leer porque la API la expone por CORS (Access-Control-Expose-Headers).
    requestId = res.headers.get('X-Request-Id') ?? undefined

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { detail?: string } | null
      throw new ApiError(res.status, body?.detail ?? `Error HTTP ${res.status}`, requestId)
    }
    if (res.status === 204) return undefined as T
    return (await res.json()) as T
  } catch (error) {
    // Se registra y se RELANZA tal cual: TanStack Query sigue recibiendo el mismo error.
    // ❌ return null aquí: la query creería que fue bien.
    if (init.signal?.aborted) {
      // Cancelar es normal (vista previa obsoleta, botón «Cancelar»): no es un error.
      log.info('api.apiFetch', 'Petición cancelada', fields(), requestId)
    } else if (error instanceof ApiError) {
      const level = error.status >= 500 ? 'error' : 'warn'
      log[level]('api.apiFetch', 'Petición fallida', { ...fields(), status: error.status }, requestId)
    } else if (error instanceof TypeError) {
      // fetch solo rechaza así si no hubo respuesta: API apagada, red o CORS.
      log.error('api.apiFetch', 'API no disponible (apagada, sin red o CORS)', fields())
    } else {
      const errName = error instanceof Error ? error.name : typeof error
      log.error('api.apiFetch', 'Respuesta ilegible', { ...fields(), errName }, requestId)
    }
    throw error
  }
}
