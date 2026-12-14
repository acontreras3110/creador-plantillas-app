// «Importar Word / PDF»: elige el archivo, convierte (async) y entrega el HTML al padre.
// Para un PDF antes pregunta cómo: texto editable o imagen idéntica.
import { useRef, useState, type ChangeEvent } from 'react'
import { importDocx, importPdf, type Imported, type PdfMode } from './importDocument'
import { Icon } from '../../lib/Icon'

type ImportDocumentButtonProps = {
  onImport: (html: string, fileName: string) => void
}

export function ImportDocumentButton({ onImport }: ImportDocumentButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [pdf, setPdf] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function run(file: File, convert: () => Promise<Imported>) {
    setBusy(true)
    setMessage(null)
    try {
      const { html, warnings } = await convert()
      // Se pregunta al final: si la conversión falla, no se ha tocado nada.
      if (!window.confirm('El documento importado reemplazará el actual. ¿Continuar?')) return
      onImport(html, file.name.replace(/\.[^.]+$/, ''))
      setMessage(warnings.join(' ') || null)
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No se pudo importar el archivo.')
    } finally {
      setBusy(false)
    }
  }

  function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget
    const file = input.files?.[0]
    input.value = '' // permite volver a elegir el mismo archivo
    if (!file) return
    const name = file.name.toLowerCase()
    if (name.endsWith('.docx')) void run(file, () => importDocx(file))
    else if (name.endsWith('.pdf')) {
      setPdf(file)
      dialogRef.current?.showModal()
    } else setMessage('Solo .docx o .pdf (un .doc antiguo hay que guardarlo como .docx).')
  }

  function choose(mode: PdfMode) {
    dialogRef.current?.close()
    if (pdf) void run(pdf, () => importPdf(pdf, mode))
  }

  return (
    <>
      <button type="button" disabled={busy} aria-busy={busy || undefined} onClick={() => inputRef.current?.click()}>
        <Icon name="upload" /> {busy ? 'Importando…' : 'Importar Word / PDF'}
      </button>
      <input ref={inputRef} type="file" accept=".docx,.pdf" hidden onChange={handleFile} />
      {message && (
        <span className="import-message" role="status">
          {message}
        </span>
      )}

      <dialog ref={dialogRef} className="import-dialog">
        <h2>Importar PDF</h2>
        <p>
          <strong>Texto editable:</strong> podrás corregir y agregar variables, pero se pierde el diseño.
        </p>
        <p>
          <strong>Como imagen:</strong> se ve igual que el original, pero su texto no se puede editar.
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={() => dialogRef.current?.close()}>
            Cancelar
          </button>
          <button type="button" onClick={() => choose('image')}>
            Como imagen
          </button>
          <button type="button" className="primary" onClick={() => choose('text')}>
            Texto editable
          </button>
        </div>
      </dialog>
    </>
  )
}
