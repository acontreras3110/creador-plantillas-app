// «Cerrar sesión» de la cabecera. Al salir, Amplify avisa por Hub y `AuthGate` cambia de pantalla:
// aquí no se toca ningún estado de sesión.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { signOut } from 'aws-amplify/auth'
import { Icon } from '../../lib/Icon'

// `menuItem`: dentro del menú de usuario es un `role="menuitem"` (se enfoca con las flechas).
export function SignOutButton({ menuItem = false }: { menuItem?: boolean }) {
  const queryClient = useQueryClient()
  const logout = useMutation({
    mutationFn: async () => {
      await signOut()
      queryClient.clear() // que no quede en memoria nada de quien salió
    },
  })

  return (
    <button
      type="button"
      role={menuItem ? 'menuitem' : undefined}
      tabIndex={menuItem ? -1 : undefined}
      onClick={() => logout.mutate()} disabled={logout.isPending}>
      <Icon name="logout" /> Cerrar sesión
    </button>
  )
}
