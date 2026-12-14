// Pestaña "Rellenar": formulario de la plantilla GUARDADA -> vista previa en vivo y PDF.
//
//   FillTemplate      useGeneratePdf (mutación cancelable) + pestaña derecha elegida
//     └─ FillSession  useTemplateForm (un formulario por versión de la plantilla)
//          ├─ DynamicForm   inputs
//          ├─ LivePreview   observa el formulario -> useQuery
//          ├─ PdfResult     resultado de la mutación
//          │    ├─ PdfViewer          pestaña «PDF»
//          │    └─ ExtractedContent   pestañas «Markdown», «Texto» y «JSON»
//          └─ PostmanRequest  observa el formulario -> petición para Postman (sin llamar a la API)
//
// Flujo del PDF:  enviar (válido) ──▶ pdf.generate(id, data) y pasar a la pestaña «PDF»
//                                    ├ isPending   -> "Generando PDF…" + botón «Cancelar»
//                                    ├ isCancelled -> "Generación cancelada"
//                                    ├ error       -> mensaje (422 de la API, 504 timeout...)
//                                    └ data        -> PDF y su contenido (+ extractionError)
// Todo ese estado (cargando/error/resultado) lo lleva useMutation: aquí no hay ni un
// useState de "loading" ni de "error".
import { useMemo, useState, type ReactNode } from 'react'
import type { PdfFormat, PdfOut, Template } from '../templates/api'
import { useGeneratePdf } from '../templates/queries'
import { DynamicForm } from './DynamicForm'
import { ExtractedContent } from './ExtractedContent'
import { EXTRACT_FORMATS } from './extractFormats'
import { buildFormFields, type FormField, type FormValues } from './formModel'
import { LivePreview } from './LivePreview'
import { PdfViewer } from './PdfViewer'
import { PostmanRequest } from './PostmanRequest'
import { useTemplateForm } from './useTemplateForm'
import { Icon } from '../../lib/Icon'
import { plural } from '../../lib/plural'

type ResultView = 'preview' | 'pdf' | PdfFormat | 'postman'
type PdfState = ReturnType<typeof useGeneratePdf>

export function FillTemplate({ template, active }: { template: Template; active: boolean }) {
  // Derivado y caro (analiza 100 KB de HTML): solo se recalcula si cambia la plantilla.
  const fields = useMemo(() => buildFormFields(template), [template])
  // La mutación y la pestaña viven AQUÍ, por encima de la `key`: guardar una versión nueva
  // de la plantilla reinicia el formulario pero no pierde el PDF ya generado.
  const pdf = useGeneratePdf()
  const [view, setView] = useState<ResultView>('preview')

  return (
    // key: al guardar una nueva versión (updatedAt cambia) el formulario se regenera.
    <FillSession
      key={template.updatedAt}
      template={template}
      fields={fields}
      pdf={pdf}
      view={view}
      onViewChange={setView}
      active={active}
    />
  )
}

type FillSessionProps = {
  template: Template
  fields: FormField[]
  pdf: PdfState
  view: ResultView
  onViewChange: (view: ResultView) => void
  active: boolean // la pestaña «Rellenar» está visible
}

function FillSession({ template, fields, pdf, view, onViewChange, active }: FillSessionProps) {
  const form = useTemplateForm(fields)

  // Llamado por handleSubmit SOLO con datos válidos.
  // Cambiar de pestaña va en el EVENTO que lo causa.
  // ❌ useEffect(() => { if (pdf.isPending) setView('pdf') }, [pdf.isPending])
  const handleValid = (values: FormValues) => {
    onViewChange('pdf')
    pdf.generate(template.id, template.updatedAt, values)
  }

  // DERIVADOS de la mutación. Al volver a generar, `data` queda undefined al instante: los avisos y
  // el contenido anteriores desaparecen solos.
  // ❌ useState + useEffect para copiar `data.extractionError`: habría que acordarse de borrarlo.
  const outdated = pdf.data !== undefined && pdf.updatedAt !== template.updatedAt
  const extractionError = pdf.data?.extractionError

  return (
    <div className="fill-layout">
      <section>
        <p className="muted">
          Formulario generado desde la versión <strong>guardada</strong> de «{template.name}» ({plural(fields.length, 'variable')}). Los cambios sin guardar del editor no aparecen aquí.
        </p>
        <DynamicForm
          form={form}
          fields={fields}
          onSubmit={handleValid}
          submitLabel={pdf.isPending ? 'Generando PDF…' : 'Generar PDF'}
          submitting={pdf.isPending}
          onCancel={pdf.cancel}
        />
      </section>

      <aside className="fill-result">
        <nav className="view-tabs result-tabs" aria-label="Resultado">
          <button type="button" aria-pressed={view === 'preview'} onClick={() => onViewChange('preview')}>
            <Icon name="eye" /> Vista previa
          </button>
          <button type="button" aria-pressed={view === 'pdf'} onClick={() => onViewChange('pdf')}>
            <Icon name={pdf.isPending ? 'clock' : 'file'} /> PDF
            {pdf.isPending && <span className="sr-only"> (generando)</span>}
          </button>
          {EXTRACT_FORMATS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => onViewChange(id)}>
              {label}
            </button>
          ))}
          <button type="button" aria-pressed={view === 'postman'} onClick={() => onViewChange('postman')}>
            Postman
          </button>
        </nav>

        {/* Fuera de las pestañas: se ven en cualquiera (tras generar estás en «PDF»). */}
        {outdated && (
          <p className="result-notice" role="status">
            <Icon name="warning" /> Este resultado es de una versión anterior de la plantilla: vuelve a generar el PDF.
          </p>
        )}
        {extractionError && (
          <p className="result-notice" role="alert">
            <Icon name="warning" /> {extractionError}. El PDF sí está disponible.
          </p>
        )}

        {/* Mismo truco que las pestañas de página: ambas montadas, la inactiva con `hidden`.
            ❌ Renderizado condicional: el visor se desmontaría (perdiendo zoom y scroll). */}
        <div hidden={view !== 'preview'}>
          <LivePreview
            control={form.control}
            templateId={template.id}
            updatedAt={template.updatedAt}
            visible={active && view === 'preview'}
          />
        </div>
        <div hidden={view !== 'pdf'}>
          <PdfResult pdf={pdf}>{(data) => <PdfViewer base64={data.pdfBase64} filename={data.filename} />}</PdfResult>
        </div>
        {EXTRACT_FORMATS.map((format) => (
          <div key={format.id} hidden={view !== format.id}>
            <PdfResult pdf={pdf}>
              {(data) => (
                <ExtractedContent format={format} content={data.extracted?.[format.id]} pdfName={data.filename} />
              )}
            </PdfResult>
          </div>
        ))}
        {/* Fuera de PdfResult: no depende de haber generado el PDF. */}
        <div hidden={view !== 'postman'}>
          <PostmanRequest control={form.control} fields={fields} templateId={template.id} />
        </div>
      </aside>
    </div>
  )
}

// Los estados «sin resultado» son los mismos para el PDF y los tres formatos: se escriben una vez.
// `children` es una función (render prop): solo se llama cuando hay datos, ya tipados.
function PdfResult({ pdf, children }: { pdf: PdfState; children: (data: PdfOut) => ReactNode }) {
  if (pdf.isPending) return <p className="muted"><Icon name="clock" /> Generando PDF en el servidor…</p>
  // Cancelar es una decisión del usuario, no un fallo: mensaje neutro, sin rojo.
  if (pdf.isCancelled) return <p className="muted">Generación cancelada.</p>
  if (pdf.error) return <p className="error"><Icon name="warning" /> {pdf.error.message}</p>
  if (pdf.data) return children(pdf.data)
  return <p className="muted">Rellena el formulario y pulsa «Generar PDF».</p>
}
