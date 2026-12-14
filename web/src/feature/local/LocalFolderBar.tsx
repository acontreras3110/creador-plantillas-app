// Sección «Carpeta local»: elegirla, cambiarla, olvidarla y abrir sus .html.
// No toca el editor: avisa con `onOpen(archivo)` y decide el workspace (cambios sin guardar).
import { useRef } from 'react'
import { supportsLocalFolders, type LocalSource } from './localFolder'
import { useFolderAction, useLocalFiles, useLocalFolder } from './queries'
import { Icon } from '../../lib/Icon'

type LocalFolderBarProps = {
  current: LocalSource | undefined // archivo abierto en el editor
  onOpen: (source: LocalSource) => void
  openError: string | null
}

export function LocalFolderBar({ current, onOpen, openError }: LocalFolderBarProps) {
  const folder = useLocalFolder()
  const action = useFolderAction()
  const ready = folder.data?.permission === 'granted' ? folder.data : null
  const files = useLocalFiles(ready)
  const listRef = useRef<HTMLDetailsElement>(null)

  if (!supportsLocalFolders()) {
    return (
      <section className="local-bar" aria-label="Carpeta local">
        <span className="muted">
          <Icon name="laptop" /> Carpeta local: este navegador no permite abrir carpetas (funciona en Chrome y Edge). El resto de la app
          sigue igual; para traer un archivo usa «Importar HTML».
        </span>
      </section>
    )
  }

  const error = openError ?? action.error?.message ?? folder.error?.message ?? files.error?.message

  return (
    <section className="local-bar" aria-label="Carpeta local">
      <strong>
        <Icon name="laptop" /> Carpeta local
      </strong>
      {folder.data ? (
        <span title="El navegador no da la ruta completa de la carpeta, solo su nombre.">
          <Icon name="folder" /> {folder.data.handle.name} <span className="muted">(el navegador no muestra la ruta)</span>
        </span>
      ) : (
        <span className="muted">Abre y guarda .html de una carpeta tuya.</span>
      )}

      {folder.data && !ready && (
        <button type="button" className="primary" onClick={() => action.mutate({ type: 'allow', handle: folder.data!.handle })}>
          Permitir acceso
        </button>
      )}
      {ready && (
        <details
          ref={listRef}
          className="template-picker"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.removeAttribute('open')
          }}
          // Al desplegar, releer: puede haber archivos nuevos.
          onToggle={(e) => {
            if (e.currentTarget.open) void files.refetch()
          }}
        >
          <summary>Abrir archivo</summary>
          <div className="template-tree">
            {files.isPending && <p className="muted">Leyendo…</p>}
            {files.data?.length === 0 && <p className="muted">No hay archivos .html en la carpeta.</p>}
            <ul>
              {files.data?.map((fileName) => (
                <li key={fileName}>
                  <button
                    type="button"
                    aria-current={current?.folder.id === ready.id && current.fileName === fileName}
                    onClick={() => {
                      listRef.current?.removeAttribute('open')
                      onOpen({ folder: ready, fileName })
                    }}
                  >
                    <Icon name="file" /> {fileName}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
      <button type="button" onClick={() => action.mutate({ type: 'pick' })} disabled={action.isPending}>
        {folder.data ? 'Cambiar carpeta' : 'Elegir carpeta'}
      </button>
      {folder.data && (
        <button type="button" onClick={() => action.mutate({ type: 'forget' })} disabled={action.isPending}>
          Olvidar
        </button>
      )}
      {error && (
        <span className="error" role="alert">
          <Icon name="warning" /> {error}
        </span>
      )}
      <p className="muted local-hint">
        Un archivo abierto se puede rellenar y convertir en PDF sin subirlo a la base de datos.
        {current && folder.data && current.folder.id !== folder.data.id && (
          <> El archivo abierto sigue siendo el de «{current.folder.handle.name}»: «Guardar» escribe allí.</>
        )}
      </p>
    </section>
  )
}
