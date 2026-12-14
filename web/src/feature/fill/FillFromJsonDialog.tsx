// Diálogo «Rellenar desde JSON»: pegar o elegir un archivo .json (mismo patrón que ImportHtmlDialog).
//
// El diálogo NO toca el formulario: interpreta el texto y, solo si el JSON es válido, entrega
// los valores al padre con `onFill`. Si no lo es, el error se queda aquí dentro.
// `onFill` devuelve false si el usuario no quiso reemplazar: el diálogo sigue abierto con su texto.
import { useRef, useState, type ChangeEvent } from 'react'
import type { FormField } from './formModel'
import { parseJsonData, type JsonImport } from './jsonImport'
import { Icon } from '../../lib/Icon'

type FillFromJsonDialogProps = {
  fields: FormField[]
  onFill: (result: Extract<JsonImport, { ok: true }>) => boolean
}

export function FillFromJsonDialog({ fields, onFill }: FillFromJsonDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  const close = () => dialogRef.current?.close()

  // Escribir o cargar otro archivo borra el error anterior: va en el evento, no en un efecto.
  const changeText = (value: string) => {
    setText(value)
    setError(null)
  }

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // permite volver a elegir el mismo archivo
    if (!file) return
    if (file.size > 5_000_000) {
      setError('El archivo supera 5 MB')
      return
    }
    try {
      changeText(await file.text())
    } catch {
      setError('No se pudo leer el archivo')
    }
  }

  function handleFill() {
    const result = parseJsonData(text, fields)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (!onFill(result)) return
    changeText('')
    close()
  }

  return (
    <>
      {/* type="button" en todos: el diálogo vive dentro del <form>. */}
      <button type="button" onClick={() => dialogRef.current?.showModal()}>
        <Icon name="upload" /> Rellenar desde JSON
      </button>

      <dialog ref={dialogRef} className="import-dialog">
        <h2>Rellenar desde JSON</h2>
        <p className="muted">
          Pega el JSON o elige un archivo. Sirve el de la pestaña «Postman» o solo el objeto de datos. Reemplaza todo el
          formulario; lo que la plantilla no usa se ignora.
        </p>

        <input type="file" accept=".json,application/json" onChange={handleFile} />

        <textarea
          aria-label="JSON"
          value={text}
          onChange={(e) => changeText(e.target.value)}
          placeholder={'{\n  "data": {\n    "cliente": "Ana Pérez"\n  }\n}'}
          rows={12}
          spellCheck={false}
        />
        {error && (
          <p className="error" role="alert">
            <Icon name="warning" /> {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" onClick={close}>
            Cancelar
          </button>
          <button type="button" disabled={text.trim() === ''} onClick={handleFill}>
            Rellenar formulario
          </button>
        </div>
      </dialog>
    </>
  )
}
