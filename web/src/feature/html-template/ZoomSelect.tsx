import type { Zoom } from './useSheetZoom'

type ZoomSelectProps = { value: Zoom; options: number[]; onChange: (zoom: Zoom) => void }

export function ZoomSelect({ value, options, onChange }: ZoomSelectProps) {
  return (
    <label className="zoom-select">
      Zoom{' '}
      <select value={value} onChange={(e) => onChange(e.target.value === 'fit' ? 'fit' : Number(e.target.value))}>
        <option value="fit">Ajustar</option>
        {options.map((z) => (
          <option key={z} value={z}>
            {Math.round(z * 100)}%
          </option>
        ))}
      </select>
    </label>
  )
}
