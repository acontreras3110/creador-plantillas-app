// «Guardar» junto al PDF generado.
//
//   sin guardar --clic--> guardando --> guardado ✓
//                              └──────> error -> «Reintentar»
//
// La mutación llega de FillTemplate (vive por encima de la `key` de la sesión): si aquí hubiera un
// useState/useMutation propio, al guardar una versión nueva de la plantilla el botón se remontaría
// y «olvidaría» que ese PDF ya estaba guardado.
//
// 🔑 «guardado» no es un useState: se DERIVA, y siempre preguntando por ESTE PDF (su fileName).
//    ❌ const [saved, setSaved] = useState(false): el siguiente PDF heredaría el «guardado».
//    ❌ save.isSuccess a secas: es del último que se guardó, que puede ser el anterior.
//    ✅ Está en la lista de S3 (así, si lo borras en «Mis PDF», el botón vuelve solo).
import { Icon } from '../../lib/Icon'
import { PdfTooLargeError } from './api'
import { pdfFileName } from './names'
import { useSavedPdfs, type useSavePdf } from './queries'

type SavePdfButtonProps = {
  save: ReturnType<typeof useSavePdf>
  base64: string
  templateName: string
  generatedAt: number
}

export function SavePdfButton({ save, base64, templateName, generatedAt }: SavePdfButtonProps) {
  const files = useSavedPdfs(true)
  const fileName = pdfFileName(templateName, generatedAt)

  const isThis = save.variables?.fileName === fileName
  const saving = isThis && save.isPending
  // Sin lista (cargando o caída) queda el resultado de la subida.
  const saved = !saving && (files.data ? files.data.some((pdf) => pdf.fileName === fileName) : isThis && save.isSuccess)
  const failed = isThis && save.isError

  return (
    <div className="pdf-save">
      <button type="button" onClick={() => save.mutate({ fileName, base64 })} disabled={saving || saved}>
        <Icon name={saved ? 'check' : saving ? 'clock' : 'upload'} />{' '}
        {saved ? 'Guardado en Mis PDF' : saving ? 'Guardando…' : failed ? 'Reintentar guardar' : 'Guardar'}
      </button>
      {failed && !saved && (
        <span className="error" role="alert">
          <Icon name="warning" />{' '}
          {save.error instanceof PdfTooLargeError ? save.error.message : `No se pudo guardar (${save.error.name}).`}
        </span>
      )}
    </div>
  )
}
