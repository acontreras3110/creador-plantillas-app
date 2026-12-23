// «Importar Word / PDF»: elige el archivo, convierte (async) y entrega el HTML al padre.
// Para un PDF antes pregunta cómo: texto editable o imagen idéntica.
import { useRef, useState, type ChangeEvent } from 'react'
import { importDocx, importPdf, type Imported, type PdfMode } from './importDocument'
import { Icon } from '../../lib/Icon'

const MAX_INPUT_BYTES = 25 * 1024 * 1024 // 25 MB

/** El nombre no basta: un .docx es un ZIP («PK\x03\x04») y un PDF empieza por «%PDF-». */
async function checkHeader(file: File, kind: 'docx' | 'pdf'): Promise<string | null> {
  if (file.size > MAX_INPUT_BYTES) return 'El archivo supera 25 MB.'
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer())
  if (kind === 'docx') {
    return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04
      ? null
      : 'El archivo no es un Word (.docx) válido.'
  }
  return new TextDecoder().decode(head).includes('%PDF-') ? null : 'El archivo no es un PDF válido.'
}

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
    const kind = name.endsWith('.docx') ? 'docx' : name.endsWith('.pdf') ? 'pdf' : null
    if (kind) {
      void checkHeader(file, kind)
        .then((problem) => {
          if (problem) return setMessage(problem)
          if (kind === 'docx') void run(file, () => importDocx(file))
          else {
            setPdf(file)
            dialogRef.current?.showModal()
          }
        })
        .catch(() => setMessage('No se pudo leer el archivo.'))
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
