// Blob URL ("blob:http://localhost:5173/uuid") de un contenido que está en memoria, para
// <iframe src> o <a download>. El navegador NO libera esos bytes solo: hay que revocar la URL.
//
// 🔑 useEffect = sincronizar con algo EXTERNO a React (aquí: memoria de blobs del navegador).
//    Crear el recurso en el efecto y liberarlo en el CLEANUP:
//    - llega otro contenido -> cleanup del anterior (revoke) -> efecto con el nuevo;
//    - se desmonta          -> cleanup (revoke).
//    En desarrollo, StrictMode monta-desmonta-monta: el cleanup evita que se filtre la 1ª URL.
import { useEffect, useState } from 'react'

/** `toBlob` debe ser ESTABLE (definida fuera del componente): una nueva por render = bucle. */
export function useObjectUrl<T>(source: T, toBlob: (source: T) => Blob): string | null {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    const objectUrl = URL.createObjectURL(toBlob(source))
    // La regla set-state-in-effect avisa (suele indicar estado derivable en el render).
    // Aquí NO lo es: la URL es un recurso externo que debe nacer y morir con el efecto.
    // ❌ useMemo(() => createObjectURL(...)) + revoke en cleanup: StrictMode ejecuta
    //    cleanup + efecto otra vez -> revoca la URL que se está mostrando.
    // oxlint-disable-next-line react/set-state-in-effect
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [source, toBlob])

  return url
}
