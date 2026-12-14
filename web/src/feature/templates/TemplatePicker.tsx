// Desplegable «abrir plantilla» como árbol de secciones.
//
// Abrir y cerrar cada nivel lo hace el propio <details> del navegador: no hace falta estado.
import { useRef } from 'react'
import type { TemplateSummary } from './api'
import { countTemplates, toText, type FolderNode } from './folders'
import { Icon } from '../../lib/Icon'

type TemplatePickerProps = {
  tree: FolderNode
  current: TemplateSummary | undefined // undefined = plantilla nueva
  disabled: boolean
  onOpen: (id: number | null) => void
}

export function TemplatePicker({ tree, current, disabled, onOpen }: TemplatePickerProps) {
  const ref = useRef<HTMLDetailsElement>(null)

  function choose(id: number | null) {
    ref.current?.removeAttribute('open')
    onOpen(id) // el padre decide (puede cancelar si hay cambios sin guardar)
  }

  return (
    <details
      ref={ref}
      className="template-picker"
      // Cerrar al hacer clic fuera: el foco sale del desplegable.
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.removeAttribute('open')
      }}
    >
      <summary aria-label="Abrir plantilla">
        {disabled ? (
          'Cargando…'
        ) : (
          <>
            <Icon name={current ? 'file' : 'folder'} /> {current ? current.name : 'Abrir plantilla'}
          </>
        )}
      </summary>
      <div className="template-tree">
        <button type="button" onClick={() => choose(null)}>
          + Nueva plantilla
        </button>
        <Level node={tree} currentId={current?.id} currentFolder={current?.folder} onChoose={choose} />
      </div>
    </details>
  )
}

type LevelProps = {
  node: FolderNode
  currentId: number | undefined
  currentFolder: string | undefined
  onChoose: (id: number) => void
}

// Componente RECURSIVO: una sección contiene secciones (que se pintan con él mismo).
function Level({ node, currentId, currentFolder, onChoose }: LevelProps) {
  return (
    <ul>
      {node.folders.map((folder) => (
        <li key={folder.path}>
          {/* Abierta de entrada la rama de la plantilla actual. */}
          <details open={currentFolder === folder.path || currentFolder?.startsWith(`${folder.path}/`)}>
            <summary title={toText(folder.path)}>
              <Icon name="folder" /> {folder.name} <span className="count">{countTemplates(folder)}</span>
            </summary>
            <Level node={folder} currentId={currentId} currentFolder={currentFolder} onChoose={onChoose} />
          </details>
        </li>
      ))}
      {node.templates.map((t) => (
        <li key={t.id}>
          <button type="button" aria-current={t.id === currentId} onClick={() => onChoose(t.id)}>
            <Icon name="file" /> {t.name}
          </button>
        </li>
      ))}
    </ul>
  )
}
