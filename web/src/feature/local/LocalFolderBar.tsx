// Tarjeta «Carpeta»: qué carpeta usa, el permiso y la lista de sus archivos .html.
// Solo se monta cuando el destino es «En una carpeta de mi equipo» (y por tanto el navegador la soporta).
//
// ❌ Antes: «Elegir carpeta» / «Permitir acceso» estaban aquí Y en la barra, más «Cambiar» y «Olvidar».
// ✅ Cada acción aparece UNA vez: el permiso (o elegir carpeta) aquí; cambiar/olvidar en «⋯ Más».
//
// No toca el editor: avisa con `onOpen(archivo)` y decide el workspace (cambios sin guardar).
import { useRef } from 'react'
import type { LocalSource } from './localFolder'
import { useLocalFiles, useLocalFolder } from './queries'
import { Icon } from '../../lib/Icon'

type LocalFolderBarProps = {
  current: LocalSource | undefined // archivo abierto en el editor
  onOpen: (source: LocalSource) => void
  openError: string | null
  access: { label: string; onRequest: () => void; disabled?: boolean } | undefined // único botón de permiso / elegir carpeta
  folderError: string | null // error de la última acción de carpeta (elegir, permiso, olvidar)
}

export function LocalFolderBar({ current, onOpen, openError, access, folderError }: LocalFolderBarProps) {
  const folder = useLocalFolder()
  const ready = folder.data?.permission === 'granted' ? folder.data : null
  const files = useLocalFiles(ready)
  const listRef = useRef<HTMLDetailsElement>(null)

  const error = openError ?? folderError ?? folder.error?.message ?? files.error?.message
  // ❌ `?? current.folder`: tras «Olvidar carpeta» la tarjeta seguía diciendo «Carpeta: X».
  // ✅ Solo la carpeta ELEGIDA; la del archivo abierto se explica en la nota de abajo.
  const folderName = folder.data?.handle.name
  const picking = access?.label === 'Elegir carpeta'

  return (
    <section className="local-card" aria-label="Carpeta de tu equipo">
      <p className="local-folder">
        <Icon name="folder" />{' '}
        {folderName ? (
          <>
            Carpeta: <strong title="El navegador no da la ruta completa, solo el nombre de la carpeta.">{folderName}</strong>
          </>
        ) : (
          'Aún no elegiste una carpeta'
        )}
      </p>

      {access && (
        <div className="local-access">
          <button
            type="button"
            className="primary"
            onClick={access.onRequest}
            disabled={access.disabled}
            title={
              picking
                ? 'Elige la carpeta de tu equipo donde están o se guardarán tus archivos .html'
                : 'Permite que la aplicación lea y escriba archivos .html en esta carpeta'
            }
          >
            {access.label}
          </button>
          <span className="muted">
            {picking
              ? 'Aquí se guardarán y abrirán tus archivos .html; no se sube nada.'
              : 'El navegador pide permiso cada vez que abres la aplicación; no se sube nada.'}
          </span>
        </div>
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
          <summary title="Abre uno de los archivos .html de la carpeta">Archivos de la carpeta</summary>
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

      {current && current.folder.id !== folder.data?.id && (
        <p className="muted local-note">
          El archivo abierto es de la carpeta «{current.folder.handle.name}»: «Guardar cambios» escribe allí.
        </p>
      )}
      {error && (
        <span className="error" role="alert">
          <Icon name="warning" /> {error}
        </span>
      )}
    </section>
  )
}
