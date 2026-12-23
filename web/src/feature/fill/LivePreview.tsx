// Vista previa EN VIVO: el HTML que devuelve la API con lo que se va escribiendo.
//
// Flujo reactivo:
//   tecla -> useWatch -> snapshot (string) -> useDebouncedValue (400 ms)
//         -> nueva queryKey -> POST /render (aborta la anterior) -> <iframe srcDoc>
//
// 🔑 ¿Por qué es un componente APARTE y pequeño?
//   useWatch re-renderiza SOLO al componente que lo llama.
//   ❌ form.watch() / useWatch en DynamicForm o en su padre: 40 campos re-renderizados por tecla.
//   ✅ useWatch aquí: por tecla se re-renderiza solo esta vista previa.
//
// Se muestra aunque el formulario tenga errores: observa los valores "en crudo", no los
// validados (la API de /render no exige los obligatorios).
import { useMemo } from 'react'
import { useWatch, type Control } from 'react-hook-form'
import { inertLinks } from '../html-template/link'
import { PAGE_SIZES, readPageSize } from '../html-template/pageSize'
import { useSheetZoom } from '../html-template/useSheetZoom'
import { ZoomSelect } from '../html-template/ZoomSelect'
import { useTemplatePreview } from '../templates/queries'
import type { FillSource } from './fillSource'
import type { FormValues } from './formModel'
import { useDebouncedValue } from './useDebouncedValue'
import { Icon } from '../../lib/Icon'

// Por defecto «Ajustar» (al ancho de la mesa); estos son los zooms fijos.
const ZOOM_OPTIONS = [0.5, 0.6, 0.75, 1, 1.25]

type LivePreviewProps = {
  control: Control<FormValues>
  source: FillSource
  visible: boolean // oculta (otra pestaña) = no gastar peticiones
}

export function LivePreview({ control, source, visible }: LivePreviewProps) {
  // Suscripción a TODO el formulario: teclas, «Limpiar», añadir y quitar filas.
  const values = useWatch({ control })
  // A string AQUÍ, durante el render:
  //   - RHF muta por dentro sus arrays de filas; el string es una "foto" inmutable.
  //   - Se compara por VALOR, así el debounce solo se reinicia si algo cambió de verdad.
  const snapshot = JSON.stringify(values)
  const debounced = useDebouncedValue(snapshot, 400)

  const preview = useTemplatePreview(source, debounced, visible)
  const paper = PAGE_SIZES[readPageSize(preview.data?.html ?? '')]
  const { zoom, setZoom, scale, deskRef } = useSheetZoom('fill', 'fit', paper.width)

  const srcDoc = useMemo(() => inertLinks(preview.data?.html ?? ''), [preview.data])

  // DERIVADO: o aún no pasó la pausa, o la petición está viajando.
  const updating = snapshot !== debounced || preview.isFetching

  return (
    <div className="live-preview">
      <div className="preview-toolbar">
        {/* role="status": los lectores de pantalla anuncian el cambio sin robar el foco. */}
        <span className="muted" role="status">
          {updating ? 'Actualizando…' : preview.isSuccess ? 'Vista previa actualizada' : ''}
        </span>
        <ZoomSelect value={zoom} options={ZOOM_OPTIONS} onChange={setZoom} />
      </div>

      {preview.isError && (
        <p className="error">
          <Icon name="warning" /> No se pudo generar la vista previa: {preview.error.message}{' '}
          <button type="button" onClick={() => void preview.refetch()}>
            Reintentar
          </button>
        </p>
      )}
      {preview.isPending && <p className="muted">Cargando vista previa…</p>}

      {preview.data && (
        <div className="preview-desk" ref={deskRef}>
          <div className="preview-sheet" style={{ zoom: scale, width: paper.width }}>
            {/*
              sandbox="" = el máximo aislamiento: sin scripts, sin formularios y sin acceso a
              nuestra página (origen opaco). El HTML ya viene saneado: es una segunda barrera.
              (DocumentPreview usa allow-same-origin para medir la altura; aquí no hace falta:
              alto fijo y scroll dentro del iframe.)
              ⚠️ A diferencia del PDF (Chromium sin red), este iframe SÍ puede cargar recursos
              remotos de la plantilla (imágenes, fuentes): puede verse distinto del PDF.
            */}
            <iframe
              title="Vista previa con tus datos"
              sandbox=""
              srcDoc={srcDoc}
              style={{ height: `calc((100vh - 190px) / ${scale})` }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
