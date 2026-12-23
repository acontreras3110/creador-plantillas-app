// Base64 de la API -> Blob. Lo usan el visor y «Guardar» (S3 recibe los bytes, no el Base64).
// En módulo aparte: un archivo de componente solo debe exportar componentes (Fast Refresh).
export function pdfBlob(base64: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  return new Blob([bytes], { type: 'application/pdf' })
}
