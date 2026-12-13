// Nombre de las descargas de esta pestaña: documento-DD_MM_AA-HHMMSS (hora local del equipo).
// ❌ toISOString(): da la hora UTC, no la que ve el usuario en su reloj.

export function documentName(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${two(date.getDate())}_${two(date.getMonth() + 1)}_${two(date.getFullYear() % 100)}`
  const time = `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
  return `documento-${day}-${time}`
}
