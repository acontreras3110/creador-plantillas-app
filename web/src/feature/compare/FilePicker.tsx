// Zona para elegir un archivo: toda la caja es la <label> del input nativo (clic en cualquier sitio)
// y además se puede arrastrar y soltar encima. El input no se ve, pero sigue enfocable con el teclado.
// La validación real (tipo, tamaño, cabecera) la hace quien recibe el archivo; aquí solo se elige.
import { useId, useState } from 'react'
import { Icon } from '../../lib/Icon'

type FilePickerProps = {
  label: string
  file: File | null
  disabled: boolean
  onChange: (file: File | null) => void
  accept?: string
  hint?: string
}

export function FilePicker({
  label,
  file,
  disabled,
  onChange,
  accept = 'application/pdf,.pdf',
  hint = 'Arrastra aquí un PDF o haz clic para elegirlo',
}: FilePickerProps) {
  const id = useId()
  const [over, setOver] = useState(false)

  return (
    <label
      htmlFor={id}
      className="drop-zone"
      data-over={over}
      data-filled={file !== null}
      onDragOver={(e) => {
        e.preventDefault() // sin esto el navegador no permite soltar
        if (!disabled) setOver(true)
      }}
      // ❌ setOver(false) siempre: al pasar sobre un hijo también salta y la zona parpadea.
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const dropped = e.dataTransfer.files[0]
        if (!disabled && dropped) onChange(dropped)
      }}
    >
      <Icon name={file ? 'file' : 'upload'} />
      <strong id={`${id}-title`}>{label}</strong>
      <span id={`${id}-hint`} className="muted">
        {file ? `${file.name} · ${(file.size / 1024).toFixed(0)} KB` : hint}
      </span>
      <input
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-hint`}
        // Misma ruta/archivo dos veces seguidas no dispara onChange: se reinicia el valor.
        onChange={(e) => {
          onChange(e.target.files?.[0] ?? null)
          e.target.value = ''
        }}
      />
    </label>
  )
}
