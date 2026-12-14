// «PDF a Base64»: elige un PDF y copia (o descarga) su Base64. Todo en el navegador.
//
// 🔑 Leer el archivo es async y depende de un EVENTO (elegir archivo): se lanza desde el manejador.
//   ❌ useEffect(() => leer(file), [file])  -> estado intermedio con datos del archivo anterior.
//   ✅ Un contador en useRef descarta la lectura vieja si el usuario eligió otro a mitad.
import { useRef, useState } from 'react'
import { FilePicker } from '../compare/FilePicker'
import { CopyButton } from '../fill/CopyButton'
import { useObjectUrl } from '../fill/useObjectUrl'
import { documentName } from './documentName'
import { MAX_CHARS } from './parseBase64Pdf'
import { Icon } from '../../lib/Icon'

// Base64 ocupa 4 caracteres por cada 3 bytes: el mismo tope que al convertir en sentido contrario,
// así lo que sale de aquí siempre se puede pegar allí.
const MAX_BYTES = Math.floor(MAX_CHARS / 4) * 3
// ❌ Pintar millones de caracteres en un <textarea> congela la pestaña. Se muestra el principio;
//    «Copiar» y «Descargar» llevan el texto completo.
const PREVIEW_CHARS = 5_000

/** data:...;base64,XXXX -> XXXX. FileReader convierte sin bloquear la interfaz. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

// Fuera del componente: identidad estable (es dependencia del efecto de useObjectUrl).
const textBlob = (text: string) => new Blob([text], { type: 'text/plain' })

type Result = { base64: string; filename: string }

function Output({ base64, filename }: Result) {
  const url = useObjectUrl(base64, textBlob)
  const cut = base64.length > PREVIEW_CHARS

  return (
    <>
      <textarea aria-label="Base64 resultante" value={base64.slice(0, PREVIEW_CHARS)} rows={8} readOnly />
      <p className="muted">
        {base64.length.toLocaleString('es')} caracteres
        {cut && ' · se muestra solo el principio; «Copiar» y «Descargar» lo llevan completo'}
      </p>
      <div className="base64-actions">
        <CopyButton text={base64} label="Copiar Base64">
          {url && (
            <a href={url} download={`${filename}.txt`} className="download">
              <Icon name="download" /> Descargar .txt
            </a>
          )}
        </CopyButton>
      </div>
    </>
  )
}

export function PdfToBase64() {
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  const version = useRef(0)

  const choose = async (next: File | null) => {
    if (!next) return // se cerró el selector sin elegir: se queda lo que había
    const mine = ++version.current
    setFile(next)
    setResult(null)
    setError('')
    if (next.size > MAX_BYTES) return setError('El PDF es demasiado grande (máximo unos 22 MB).')
    try {
      const header = await next.slice(0, 1024).text()
      const base64 = header.includes('%PDF-') ? await readBase64(next) : null
      if (mine !== version.current) return
      if (base64 === null) setError('El archivo no es un PDF.')
      else setResult({ base64, filename: documentName(new Date()) })
    } catch {
      if (mine === version.current) setError('No se pudo leer el archivo.')
    }
  }

  return (
    <>
      <p className="muted">Elige un PDF para obtener su Base64. No se sube a ningún servidor.</p>
      <FilePicker label="PDF" file={file} disabled={false} onChange={(next) => void choose(next)} />
      {error && (
        <p className="error" role="alert">
          <Icon name="warning" /> {error}
        </p>
      )}
      {result && <Output {...result} />}
    </>
  )
}
