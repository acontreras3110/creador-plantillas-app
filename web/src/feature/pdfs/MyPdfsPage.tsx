// Pestaña «Mis PDF»: los PDF guardados en S3 por este usuario (ver, descargar, borrar).
//
// Cada fila es un componente con SUS mutaciones.
// ❌ Una sola useMutation en la lista: «Borrando…» no sabría de qué fila es y un segundo clic en
//    otra pisaría el estado (y el error) de la primera.
import { Icon } from '../../lib/Icon'
import { plural } from '../../lib/plural'
import type { SavedPdf } from './api'
import { useDeletePdf, useOpenPdf, useSavedPdfs } from './queries'
import './pdfs.css'

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString('es', { maximumFractionDigits: 1 })} MB`

export function MyPdfsPage({ active }: { active: boolean }) {
  const files = useSavedPdfs(active)

  return (
    <section className="my-pdfs" aria-labelledby="my-pdfs-title">
      <div className="my-pdfs-header">
        <h2 id="my-pdfs-title">Mis PDF</h2>
        {files.data && <span className="muted">{plural(files.data.length, 'archivo')}</span>}
        <button type="button" onClick={() => void files.refetch()} disabled={files.isFetching}>
          {files.isFetching ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>

      {/* isError antes que los datos: un fallo al refrescar no esconde la lista que ya había. */}
      {files.isError && (
        <p className="error" role="alert">
          <Icon name="warning" /> No se pudo cargar la lista ({files.error.name}). Pulsa «Actualizar».
        </p>
      )}
      {files.isPending && !files.isError && <p className="muted">Cargando tus PDF…</p>}
      {files.data?.length === 0 && (
        <p className="muted">Aún no has guardado ningún PDF. Genera uno en «Rellenar» y pulsa «Guardar».</p>
      )}
      {files.data && files.data.length > 0 && (
        <ul className="my-pdfs-list">
          {files.data.map((pdf) => (
            <PdfRow key={pdf.path} pdf={pdf} />
          ))}
        </ul>
      )}
    </section>
  )
}

function PdfRow({ pdf }: { pdf: SavedPdf }) {
  const open = useOpenPdf()
  const remove = useDeletePdf()

  const view = () => {
    const tab = window.open('', '_blank') // dentro del clic: no lo bloquea el navegador
    if (tab) tab.opener = null // la página abierta no puede tocar la app
    open.mutate({ pdf, download: false, tab })
  }
  const confirmRemove = () => {
    if (window.confirm(`¿Borrar «${pdf.name}»? No se puede deshacer.`)) remove.mutate(pdf.path)
  }
  const error = open.error ?? remove.error

  return (
    <li>
      <div className="my-pdfs-info">
        <strong>{pdf.name}</strong>
        <span className="muted">
          {pdf.savedAt?.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}
          {pdf.size !== undefined && ` · ${formatSize(pdf.size)}`}
        </span>
      </div>
      <div className="my-pdfs-actions">
        <button type="button" onClick={view} disabled={open.isPending || remove.isPending}>
          <Icon name="eye" /> Ver
        </button>
        <button
          type="button"
          onClick={() => open.mutate({ pdf, download: true, tab: null })}
          disabled={open.isPending || remove.isPending}
        >
          <Icon name="download" /> Descargar
        </button>
        <button type="button" onClick={confirmRemove} disabled={remove.isPending}>
          <Icon name="trash" /> {remove.isPending ? 'Borrando…' : 'Borrar'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          <Icon name="warning" /> No se pudo {open.error ? 'abrir' : 'borrar'} el PDF ({error.name}).
        </p>
      )}
    </li>
  )
}
