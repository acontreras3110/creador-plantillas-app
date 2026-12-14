// Utilidades › «Base64 ⇄ PDF»: las dos direcciones. Ambas quedan montadas y la inactiva se oculta con
// `hidden`, para no perder lo pegado o el archivo elegido al alternar.
import { useState } from 'react'
import { Base64ToPdf } from './Base64ToPdf'
import { PdfToBase64 } from './PdfToBase64'

export function Base64Page() {
  const [mode, setMode] = useState<'toPdf' | 'toBase64'>('toPdf')

  return (
    <section className="base64-page" aria-label="Base64 y PDF">
      <div className="view-tabs base64-mode" role="group" aria-label="Dirección">
        <button type="button" aria-pressed={mode === 'toPdf'} onClick={() => setMode('toPdf')}>
          Base64 → PDF
        </button>
        <button type="button" aria-pressed={mode === 'toBase64'} onClick={() => setMode('toBase64')}>
          PDF → Base64
        </button>
      </div>
      <div hidden={mode !== 'toPdf'}>
        <Base64ToPdf />
      </div>
      <div hidden={mode !== 'toBase64'}>
        <PdfToBase64 />
      </div>
    </section>
  )
}
