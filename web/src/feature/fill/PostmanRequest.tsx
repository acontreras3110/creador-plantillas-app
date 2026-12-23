// Pestaña «Postman»: la petición que genera este documento, lista para pegar fuera de la app.
//
//   tecla -> useWatch -> toPdfData (misma transformación que «Generar PDF») -> JSON en pantalla
//
// 🔑 Es estado DERIVADO del formulario: no hay useState, ni useEffect, ni llamada a la API.
//   ❌ Mostrar `pdf.variables` (lo último enviado): exigiría generar antes y quedaría viejo.
//   ✅ useWatch: refleja lo que hay ahora, también tras «datos de prueba» y «Limpiar».
//
// 🔒 El JSON lleva lo que escribió el usuario: se pinta como TEXTO en <pre>, nunca como HTML.
import { useWatch, type Control } from 'react-hook-form'
import { API_URL } from '../../api/client'
import { pdfPath } from '../templates/api'
import { CopyButton } from './CopyButton'
import { blobOf } from './extractFormats'
import { missingRequired, toPdfData, type FormField, type FormValues } from './formModel'
import { useObjectUrl } from './useObjectUrl'
import { authEnabled } from '../auth/config'
import { Icon } from '../../lib/Icon'

// Fuera del componente: identidad ESTABLE (es dependencia del efecto de useObjectUrl).
const jsonBlob = blobOf('application/json')

type PostmanRequestProps = {
  control: Control<FormValues>
  fields: FormField[]
  templateId: number
}

export function PostmanRequest({ control, fields, templateId }: PostmanRequestProps) {
  // Sin `name`, observa el formulario entero (siempre completo: parte de los valores iniciales).
  const values = useWatch({ control }) as FormValues
  const data = toPdfData(fields, values)
  const missing = missingRequired(fields, data)

  const url = `${API_URL}${pdfPath(templateId)}`
  const json = JSON.stringify({ data }, null, 2)
  const filename = `plantilla-${templateId}-postman.json`
  const downloadUrl = useObjectUrl(json, jsonBlob)

  return (
    <div className="extracted">
      <div className="extracted-actions postman-url">
        <code>POST {url}</code>
        <CopyButton text={url} label="Copiar URL" />
      </div>
      <p className="muted postman-help">
        En Postman: Body → raw → JSON. Para recibir además el contenido del PDF, agrega junto a <code>"data"</code>:{' '}
        <code>"formats": ["markdown","text","json"]</code>
      </p>
      {/* El token NO se pinta ni se copia desde aquí: es una credencial. */}
      {authEnabled && (
        <p className="muted postman-help">
          Con inicio de sesión hace falta además la cabecera <code>Authorization: Bearer &lt;access token&gt;</code> (sin
          ella, 401). El token está en DevTools → Network → una petición a la API → Request Headers; caduca (1 h por
          defecto).
        </p>
      )}
      {missing.length > 0 && (
        <p className="result-notice" role="status">
          <Icon name="warning" /> Faltan datos obligatorios ({missing.map((f) => f.label).join(', ')}): la API responderá 422.
        </p>
      )}
      <div className="extracted-actions">
        <CopyButton text={json} label="Copiar JSON">
          {downloadUrl && (
            <a href={downloadUrl} download={filename} className="download">
              <Icon name="download" /> Descargar {filename}
            </a>
          )}
        </CopyButton>
      </div>
      {/* tabIndex: permite hacer scroll con el teclado. */}
      <pre tabIndex={0}>{json}</pre>
    </div>
  )
}
