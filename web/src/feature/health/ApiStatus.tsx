// Indicador pequeño de conexión con la API (lo que antes era toda la App).
import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../../api/client'
import { Icon } from '../../lib/Icon'

type Health = { status: string }

export function ApiStatus() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => apiFetch<Health>('/api/health'),
  })

  return (
    <span className="api-status">
      API:{' '}
      {/* El icono es decorativo: el estado en palabras va en .sr-only para lectores de pantalla. */}
      {health.isPending && (
        <span title="Conectando">
          <Icon name="clock" /> <span className="sr-only">conectando</span>
        </span>
      )}
      {health.isError && (
        <span className="error" title={health.error.message}>
          <Icon name="close" /> sin conexión
        </span>
      )}
      {health.isSuccess && (
        <span className="api-ok" title="Conectada">
          <Icon name="check" /> <span className="sr-only">conectada</span>
        </span>
      )}
    </span>
  )
}
