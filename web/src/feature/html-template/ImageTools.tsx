// Botón «Imagen» y aviso de imágenes externas. Los dos usan el mismo selector de archivo.
//
// 🔑 Leer y reducir la imagen es ASYNC: mientras tanto puedes seguir escribiendo. Por eso este
//    componente no recibe `html` para modificarlo: entrega el data URL y el padre lo aplica
//    sobre el HTML de ESE momento (updater funcional).
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { fileToDataUrl, IMAGE_ACCEPT } from './images'
import { Icon } from '../../lib/Icon'

type ImageButtonProps = {
  label: ReactNode
  disabled?: boolean
  onPick: (dataUrl: string, fileName: string) => void
}

export function ImageButton({ label, disabled = false, onPick }: ImageButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget
    const file = input.files?.[0]
    input.value = '' // permite volver a elegir el mismo archivo
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      onPick(await fileToDataUrl(file), file.name)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer la imagen.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" disabled={disabled || busy} aria-busy={busy || undefined} onClick={() => inputRef.current?.click()}>
        {busy ? 'Procesando…' : label}
      </button>
      <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} hidden onChange={handleChange} />
      {error && <span className="error"><Icon name="warning" /> {error}</span>}
    </>
  )
}

type ExternalImagesWarningProps = {
  urls: string[]
  onReplace: (url: string, dataUrl: string) => void
}

export function ExternalImagesWarning({ urls, onReplace }: ExternalImagesWarningProps) {
  if (urls.length === 0) return null
  return (
    <div className="image-warning" role="status">
      <p><Icon name="warning" /> Estas imágenes no saldrán en el PDF (se genera sin red). Sustitúyelas por el archivo:</p>
      <ul>
        {urls.map((url) => (
          <li key={url}>
            <code title={url}>{url}</code>
            <ImageButton label="Elegir archivo" onPick={(dataUrl) => onReplace(url, dataUrl)} />
          </li>
        ))}
      </ul>
    </div>
  )
}
