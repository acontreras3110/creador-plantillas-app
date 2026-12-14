// Partes de la File System Access API que aún no vienen en lib.dom (Chrome y Edge las tienen).
// Son declaraciones: no generan código. Que el tipo exista NO significa que el navegador las
// tenga: antes de llamarlas se comprueba con `supportsLocalFolders`.
export {}

declare global {
  interface FileSystemHandle {
    queryPermission(descriptor: { mode: 'readwrite' }): Promise<PermissionState>
    requestPermission(descriptor: { mode: 'readwrite' }): Promise<PermissionState>
  }
  interface Window {
    showDirectoryPicker(options?: { id?: string; mode?: 'read' | 'readwrite' }): Promise<FileSystemDirectoryHandle>
  }
}
