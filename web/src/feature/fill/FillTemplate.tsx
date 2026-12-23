// Pestaña "Rellenar": formulario de la plantilla GUARDADA (base o archivo local) -> vista previa y PDF.
//
//   FillTemplate      useGeneratePdf (mutación cancelable) + pestaña derecha elegida
//     └─ FillSession  useTemplateForm (un formulario por versión de la plantilla)
//          ├─ DynamicForm   inputs
//          ├─ LivePreview   observa el formulario -> useQuery
//          ├─ PdfResult     resultado de la mutación
//          │    ├─ PdfViewer          pestaña «PDF» (+ SavePdfButton si hay S3)
//          │    └─ ExtractedContent   pestañas «Markdown», «Texto» y «JSON»
//          └─ PostmanRequest  observa el formulario -> petición para Postman (sin llamar a la API)
//
// Flujo del PDF:  enviar (válido) ──▶ pdf.generate(source, data) y pasar a la pestaña «PDF»
//                                    ├ isPending   -> "Generando PDF…" + botón «Cancelar»
//                                    ├ isCancelled -> "Generación cancelada"
//                                    ├ error       -> mensaje (422 de la API, 504 timeout...)
//                                    └ data        -> PDF y su contenido (+ extractionError)
// Todo ese estado (cargando/error/resultado) lo lleva useMutation: aquí no hay ni un
// useState de "loading" ni de "error".
import { useMemo, useState, type ReactNode } from 'react'
import type { PdfFormat, PdfOut } from '../templates/api'
import { useGeneratePdf } from '../templates/queries'
import { DynamicForm } from './DynamicForm'
import { ExtractedContent } from './ExtractedContent'
import { EXTRACT_FORMATS } from './extractFormats'
import type { FillSource } from './fillSource'
import { buildFormFields, type FormField, type FormValues } from './formModel'
import { LivePreview } from './LivePreview'
import { PdfViewer } from './PdfViewer'
import { PostmanRequest } from './PostmanRequest'
import { useTemplateForm } from './useTemplateForm'
import { Icon, type IconName } from '../../lib/Icon'
import { plural } from '../../lib/plural'
import { storageEnabled } from '../auth/config'
import '../pdfs/pdfs.css'
import { useSavePdf } from '../pdfs/queries'
import { SavePdfButton } from '../pdfs/SavePdfButton'

type ResultView = 'preview' | 'pdf' | PdfFormat | 'postman'

// Icono de cada pestaña de contenido extraído (solo presentación).
const FORMAT_ICON: Record<PdfFormat, IconName> = { markdown: 'edit', text: 'list', json: 'code' }
type PdfState = ReturnType<typeof useGeneratePdf>
type SaveState = ReturnType<typeof useSavePdf>

type FillTemplateProps = {
  source: FillSource
  origin: string | null // "carpeta/archivo.html" si es un archivo local
  active: boolean
}

export function FillTemplate({ source, origin, active }: FillTemplateProps) {
  // Derivado y caro (analiza 100 KB de HTML): solo se recalcula si cambia la plantilla.
  const fields = useMemo(() => buildFormFields(source), [source])
  // La mutación y la pestaña viven AQUÍ, por encima de la `key`: guardar una versión nueva
  // de la plantilla reinicia el formulario pero no pierde el PDF ya generado.
  const pdf = useGeneratePdf()
  const save = useSavePdf() // junto a `pdf`: la subida de ese resultado tampoco se reinicia
  const [view, setView] = useState<ResultView>('preview')

  // Un archivo puede traer Handlebars roto o claves que la API no admite (la base nunca).
  if (source.problem) {
    return (
      <p className="error">
        <Icon name="warning" /> No se puede generar el formulario: {source.problem}
      </p>
    )
  }

  return (
    // key: al guardar una nueva versión el formulario se regenera.
    <FillSession
      key={source.version}
      source={source}
      origin={origin}
      fields={fields}
      pdf={pdf}
      save={save}
      view={view}
      onViewChange={setView}
      active={active}
    />
  )
}

type FillSessionProps = {
  source: FillSource
  origin: string | null
  fields: FormField[]
  pdf: PdfState
  save: SaveState
  view: ResultView
  onViewChange: (view: ResultView) => void
  active: boolean // la pestaña «Rellenar» está visible
}

function FillSession({ source, origin, fields, pdf, save, view, onViewChange, active }: FillSessionProps) {
  const form = useTemplateForm(fields)

  // Llamado por handleSubmit SOLO con datos válidos.
  // Cambiar de pestaña va en el EVENTO que lo causa.
  // ❌ useEffect(() => { if (pdf.isPending) setView('pdf') }, [pdf.isPending])
  const handleValid = (values: FormValues) => {
    onViewChange('pdf')
    pdf.generate(source, values)
  }

  // DERIVADOS de la mutación. Al volver a generar, `data` queda undefined al instante: los avisos y
  // el contenido anteriores desaparecen solos.
  // ❌ useState + useEffect para copiar `data.extractionError`: habría que acordarse de borrarlo.
  const outdated = pdf.data !== undefined && pdf.version !== source.version
  const extractionError = pdf.data?.extractionError
  const { name: pdfName, requestedAt } = pdf

  return (
    <div className="fill-layout">
      <section>
        <p className="muted">
          {origin === null ? (
            <>
              Formulario generado desde la versión <strong>guardada</strong> de «{source.name}»
            </>
          ) : (
            <>
              Formulario generado desde el archivo <strong>{origin}</strong>, tal como lo abriste o guardaste por última vez (no se sube
              a la base de datos)
            </>
          )}{' '}
          ({plural(fields.length, 'variable')}). Los cambios sin guardar del editor no aparecen aquí.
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
              <Icon name={FORMAT_ICON[id]} /> {label}
            </button>
          ))}
          {/* La petición de Postman apunta a /api/templates/{id}: un archivo local no tiene id. */}
          {source.id !== null && (
            <button type="button" aria-pressed={view === 'postman'} onClick={() => onViewChange('postman')}>
              <Icon name="upload" /> Postman
            </button>
          )}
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
            source={source}
            visible={active && view === 'preview'}
          />
        </div>
        <div hidden={view !== 'pdf'}>
          <PdfResult pdf={pdf}>
            {(data) => (
              <PdfViewer
                base64={data.pdfBase64}
                filename={data.filename}
                actions={
                  storageEnabled &&
                  pdfName !== undefined &&
                  requestedAt !== undefined && (
                    <SavePdfButton save={save} base64={data.pdfBase64} templateName={pdfName} generatedAt={requestedAt} />
                  )
                }
              />
            )}
          </PdfResult>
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
        {source.id !== null && (
          <div hidden={view !== 'postman'}>
            <PostmanRequest control={form.control} fields={fields} templateId={source.id} />
          </div>
        )}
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
