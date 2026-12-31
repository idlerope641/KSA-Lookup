'use client'

/**
 * Reusable native iOS-style switch.
 *
 * Visible track: 51 × 31 px, thumb: 27 × 27 px, 2 px inset on both sides.
 * The transparent button hit area is 51 × 44 px so the touch target meets the
 * 44 × 44 px minimum without enlarging the visible switch.
 */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  className = '',
  id,
}: {
  checked: boolean
  onChange: () => void
  label: string
  disabled?: boolean
  className?: string
  id?: string
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`toggle-switch ${className}`.trim()}
    >
      <span className="toggle-switch-track" aria-hidden="true">
        <span className="toggle-switch-thumb" />
      </span>
    </button>
  )
}
