// Utilidades › «Comparar PDF»: dos archivos del usuario, comparados SIN subirlos a ningún servidor.
//
// 🔑 Proceso async cancelable (lo que más importa aquí):
//   - Cada comparación tiene su AbortController en un ref (no es estado: no pinta nada).
//   - Lanzar otra, cambiar un archivo o desmontar -> abort() y la vieja lanza AbortError, que se ignora.
//   ❌ Sin esto, una comparación lenta que termina TARDE pisaría el resultado de la nueva.
//   ✅ Además cada ejecución comprueba `controller.signal.aborted` antes de escribir estado.
//
// No usa TanStack Query: no hay datos remotos (los bytes salen del disco del usuario), es una
// tarea local con progreso. `useState` con una unión discriminada evita estados imposibles
// (p. ej. "cargando" y "con resultado" a la vez).
import { useEffect, useRef, useState } from 'react'
import { CompareError, comparePdfs, type CompareResult, type Progress } from './comparePdfs'
import { FilePicker } from './FilePicker'
import { SideBySideView } from './SideBySideView'
import { TextView } from './TextView'
import { VisualView } from './VisualView'
import './compare.css'
import { Icon } from '../../lib/Icon'
import { plural } from '../../lib/plural'

type Run =
  | { status: 'idle' }
  | { status: 'running'; progress: Progress }
  | { status: 'error'; message: string }
  | { status: 'done'; result: CompareResult }

type View = 'text' | 'visual' | 'side'

export function ComparePage() {
  const [fileA, setFileA] = useState<File | null>(null)
  const [fileB, setFileB] = useState<File | null>(null)
  const [run, setRun] = useState<Run>({ status: 'idle' })
  const [view, setView] = useState<View>('text')
  // Con resultado, ¿se han vuelto a desplegar las cajas de carga? No se puede derivar de `run`:
  // hay que poder verlas SIN perder el resultado.
  const [editing, setEditing] = useState(false)
  const controller = useRef<AbortController | null>(null)

  // Al desmontar, cancelar lo que quede en vuelo.
  useEffect(() => () => controller.current?.abort(), [])

  // Cambiar un archivo invalida el resultado (y cancela lo que corra): ya no corresponde.
  const pick = (set: (f: File | null) => void) => (file: File | null) => {
    controller.current?.abort()
    set(file)
    setRun({ status: 'idle' })
    setEditing(false)
  }

  const cancel = () => {
    controller.current?.abort()
    setRun({ status: 'idle' })
  }

  const start = async () => {
    if (!fileA || !fileB) return
    controller.current?.abort() // la anterior, si seguía
    const mine = new AbortController()
    controller.current = mine
    setEditing(false)
    setRun({ status: 'running', progress: { done: 0, total: 1, label: 'Empezando…' } })
    try {
      const result = await comparePdfs(fileA, fileB, mine.signal, (progress) => {
        if (!mine.signal.aborted) setRun({ status: 'running', progress })
      })
      if (!mine.signal.aborted) setRun({ status: 'done', result })
    } catch (error) {
      if (mine.signal.aborted) return // cancelada: otra comparación o cambio de archivo manda
      setRun({
        status: 'error',
        message: error instanceof CompareError ? error.message : 'No se pudo completar la comparación.',
      })
    }
  }

  const running = run.status === 'running'
  const done = run.status === 'done'
  const showPickers = !done || editing

  return (
    <section className={run.status === 'done' ? 'compare compare-done' : 'compare'} aria-label="Comparar PDF">
      {/* Con resultado, la carga se contrae a una línea. El botón NO se desmonta al desplegar:
          así conserva el foco del teclado y el resultado sigue debajo. Aparece al terminar de
          comparar (se desmonta «Comparar», que tenía el foco), por eso lleva autoFocus. */}
      {done && (
        <div className="compare-files">
          <span>
            <Icon name="file" /> <strong>A:</strong> {fileA?.name}
          </span>
          <span>
            <Icon name="file" /> <strong>B:</strong> {fileB?.name}
          </span>
          <button type="button" autoFocus aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? 'Ocultar carga' : 'Cambiar archivos'}
          </button>
        </div>
      )}
      {/* Mismo sitio en el árbol con y sin resultado: al elegir un archivo el <input> no se remonta. */}
      {showPickers && (
        <>
          <p className="muted">Los PDF se comparan en tu navegador: no se suben a ningún servidor. Máx. 20 MB y 100 páginas.</p>
          <div className="compare-pickers">
            <FilePicker label="PDF A (original)" file={fileA} disabled={running} onChange={pick(setFileA)} />
            <FilePicker label="PDF B (nuevo)" file={fileB} disabled={running} onChange={pick(setFileB)} />
          </div>
          {!done && (
            <div className="compare-actions">
              <button type="button" className="primary" onClick={start} disabled={!fileA || !fileB || running}>
                Comparar
              </button>
              {(!fileA || !fileB) && <span className="muted">Elige los dos PDF para comparar.</span>}
              {running && (
                <button type="button" onClick={cancel}>
                  Cancelar
                </button>
              )}
            </div>
          )}
        </>
      )}

      {run.status === 'running' && (
        <div role="status">
          <progress max={run.progress.total} value={run.progress.done} />{' '}
          <span className="muted">{run.progress.label}</span>
        </div>
      )}
      {run.status === 'error' && (
        <p className="error" role="alert">
          <Icon name="warning" /> {run.message}
        </p>
      )}
      {run.status === 'done' && (
        <>
          <Summary result={run.result} />
          <nav className="view-tabs compare-tabs" aria-label="Vista de la comparación">
            {(
              [
                ['text', 'Texto'],
                ['visual', 'Visual'],
                ['side', 'Lado a lado'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
          </nav>
          {view === 'text' && <TextView result={run.result} />}
          {view === 'visual' && <VisualView result={run.result} />}
          {view === 'side' && <SideBySideView result={run.result} />}
        </>
      )}
    </section>
  )
}

function Summary({ result }: { result: CompareResult }) {
  const changed = result.pages.filter((p) => p.percent > 0)
  return (
    <div className="compare-summary" aria-label="Resumen">
      <p>
        <strong>{plural(result.textChanges, 'diferencia')}</strong> de texto · A: {result.pagesA} pág. · B: {result.pagesB} pág.
      </p>
      {result.pagesA !== result.pagesB && (
        <p className="compare-warn" role="note">
          <Icon name="warning" /> Los PDF tienen distinto número de páginas.
        </p>
      )}
      <p className="muted">
        El texto que cambia de página aparece como borrado en una y añadido en otra. Los PDF muy largos pueden tardar en compararse.
      </p>
      <p className="muted">
        Cambio visual:{' '}
        {changed.length === 0
          ? 'ninguna página difiere.'
          : changed.map((p) => `pág. ${p.page}: ${p.percent.toFixed(2)} %`).join(' · ')}
      </p>
    </div>
  )
}
