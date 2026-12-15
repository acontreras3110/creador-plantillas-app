// «Cerrar sesión» de la cabecera. Al salir, Amplify avisa por Hub y `AuthGate` cambia de pantalla:
// aquí no se toca ningún estado de sesión.
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { signOut } from 'aws-amplify/auth'

export function SignOutButton() {
  const queryClient = useQueryClient()
  const logout = useMutation({
    mutationFn: async () => {
      await signOut()
      queryClient.clear() // que no quede en memoria nada de quien salió
    },
  })

  return (
    <button type="button" onClick={() => logout.mutate()} disabled={logout.isPending}>
      Cerrar sesión
    </button>
  )
}
