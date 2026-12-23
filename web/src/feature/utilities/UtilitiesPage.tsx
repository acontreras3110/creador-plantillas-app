// Pestaña «🧰 Utilidades»: herramientas sueltas, que no dependen de la plantilla abierta.
//
// 🔑 Cada herramienta guarda su propio estado (archivos, resultado, texto pegado).
//   ❌ {tool === 'compare' ? <ComparePage/> : <Base64Page/>}  -> cambiar de subpestaña DESMONTA la
//      otra: se pierden los archivos elegidos y la comparación se cancela.
//   ✅ Ambas montadas; la inactiva se oculta con `hidden`. Aquí solo se guarda cuál se ve.
import { useState } from 'react'
import { Base64Page } from '../base64/Base64Page'
import { ComparePage } from '../compare/ComparePage'
import { PdfExtractPage } from '../pdf-extract/PdfExtractPage'
import { Icon } from '../../lib/Icon'

export function UtilitiesPage() {
  const [tool, setTool] = useState<'compare' | 'base64' | 'pdfText'>('compare')

  return (
    <div className="utilities">
      <div className="view-tabs utilities-tabs" role="group" aria-label="Utilidad">
        <button type="button" aria-pressed={tool === 'compare'} onClick={() => setTool('compare')}>
          <Icon name="compare" /> Comparar PDF
        </button>
        <button type="button" aria-pressed={tool === 'base64'} onClick={() => setTool('base64')}>
          <Icon name="code" /> Base64 ⇄ PDF
        </button>
        <button type="button" aria-pressed={tool === 'pdfText'} onClick={() => setTool('pdfText')}>
          <Icon name="file" /> PDF a texto
        </button>
      </div>
      <div hidden={tool !== 'compare'}>
        <ComparePage />
      </div>
      <div hidden={tool !== 'base64'}>
        <Base64Page />
      </div>
      <div hidden={tool !== 'pdfText'}>
        <PdfExtractPage />
      </div>
    </div>
  )
}
