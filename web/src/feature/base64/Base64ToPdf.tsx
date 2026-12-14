// «Base64 a PDF»: pega (o carga) un Base64 y obtén el PDF para verlo y descargarlo.
// Todo ocurre en el navegador: no hay petición a la API, así que no hace falta TanStack Query.
//
// 🔑 El resultado se calcula en el EVENTO (clic o archivo elegido) y se guarda en estado.
//   ❌ useEffect(() => setResult(parseBase64Pdf(text)), [text])  -> decodifica en cada tecla.
//   ✅ Al editar el texto se borra el resultado: nunca se muestra un PDF que no corresponde.
import { useRef, useState } from 'react'
import { PdfViewer } from '../fill/PdfViewer'
import { documentName } from './documentName'
import { MAX_CHARS, parseBase64Pdf, type ParsedPdf } from './parseBase64Pdf'
import { Icon } from '../../lib/Icon'
import { FilePicker } from '../compare/FilePicker'

const MAX_SHOWN_CHARS = 100_000

type Result =Exclude<ParsedPdf, { ok: true }> | { ok: true; base64: string; filename: string }

export function Base64ToPdf() {
  const [text, setText] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  // Cada acción del usuario sube el número. Leer un archivo es async: si al terminar el número
  // cambió (editó el texto, limpió o eligió otro), esa lectura ya no vale y se descarta.
  const version = useRef(0)
  // Aviso de un archivo grande que se convirtió sin volcarlo en la caja.
  const [loaded, setLoaded] = useState('')
  const [file, setFile] = useState<File | null>(null) // solo para mostrar cuál se cargó

  const change = (value: string) => {
    version.current += 1
    setText(value)
    setResult(null)
    setLoaded('')
    setFile(null)
  }

  // La fecha y hora del nombre se toman al GENERAR (en el evento), no en cada render.
  const generate = (value: string) => {
    const parsed = parseBase64Pdf(value)
    setResult(parsed.ok ? { ...parsed, filename: `${documentName(new Date())}.pdf` } : parsed)
  }

  const load = async (file: File) => {
    change('')
    setFile(file)
    const mine = version.current
    // Se mira el tamaño ANTES de leer: leer 500 MB ya congela la pestaña.
    if (file.size > MAX_CHARS) {
      setResult({ ok: false, error: 'El archivo es demasiado grande (máximo unos 22 MB de PDF).' })
      return
    }
    try {
      const content = await file.text()
      if (mine !== version.current) return
      // ❌ Meter megas en un <textarea> controlado congela la pestaña: solo se muestran los pequeños.
      if (content.length <= MAX_SHOWN_CHARS) setText(content)
      else setLoaded(`${file.name}: ${content.length.toLocaleString('es')} caracteres (no se muestran).`)
      generate(content)
    } catch {
      if (mine === version.current) setResult({ ok: false, error: 'No se pudo leer el archivo.' })
    }
  }

  return (
    <>
      <p className="muted">
        Pega el Base64 de un PDF, o la respuesta JSON de la API con <code>pdfBase64</code>. Se convierte en tu
        navegador: no se sube a ningún servidor.
      </p>

      <textarea
        aria-label="Base64 del PDF"
        value={text}
        rows={8}
        spellCheck={false}
        placeholder="JVBERi0xLjcKJeLjz9MK…"
        onChange={(e) => change(e.target.value)}
      />

      <div className="base64-actions">
        <button type="button" className="primary" disabled={!text.trim()} onClick={() => generate(text)}>
          Generar PDF
        </button>
        <button type="button" disabled={!text && !result} onClick={() => change('')}>
          Limpiar
        </button>
      </div>

      <FilePicker
        label="O carga un archivo con el Base64"
        hint="Arrastra aquí un .txt o .json, o haz clic para elegirlo"
        accept=".txt,.json,.b64,text/plain,application/json"
        file={file}
        disabled={false}
        onChange={(next) => {
          if (next) void load(next)
        }}
      />

      {loaded && <p className="muted">{loaded}</p>}
      {result && !result.ok && (
        <p className="error" role="alert">
          <Icon name="warning" /> {result.error}
        </p>
      )}
      {result?.ok && <PdfViewer base64={result.base64} filename={result.filename} />}
    </>
  )
}
