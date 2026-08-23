import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import type { GameStatus } from '../types'
import { STATUS_META } from './theme'

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

/* ------------------------------------------------------------------ button */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'md' | 'lg'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent-500 text-ink-950 hover:bg-accent-400 active:bg-accent-600',
  secondary: 'bg-ink-800 text-ink-100 hover:bg-ink-700 active:bg-ink-600 border border-ink-700',
  ghost: 'bg-transparent text-ink-300 hover:bg-ink-800 hover:text-ink-100 active:bg-ink-700',
  danger: 'bg-skip/15 text-skip hover:bg-skip/25 border border-skip/30',
}

const SIZES: Record<Size, string> = {
  md: 'h-11 px-5 text-[15px]',
  lg: 'h-14 px-8 text-base',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  fullWidth,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: Size
  icon?: ReactNode
  fullWidth?: boolean
}) {
  return (
    <button
      className={cx(
        'clip-btn inline-flex items-center justify-center gap-2 font-semibold transition-colors',
        'disabled:pointer-events-none disabled:opacity-40',
        VARIANTS[variant],
        SIZES[size],
        fullWidth && 'w-full',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  active,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={cx(
        'clip-btn inline-flex h-11 w-11 shrink-0 items-center justify-center border transition-colors',
        active
          ? 'border-accent-500 bg-accent-500/15 text-accent-500'
          : 'border-ink-700 bg-ink-850 text-ink-300 hover:bg-ink-700 hover:text-ink-100',
        'disabled:pointer-events-none disabled:opacity-40',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

/* -------------------------------------------------------------------- chip */

export function Chip({
  selected,
  onClick,
  tone = 'neutral',
  children,
}: {
  selected?: boolean
  onClick?: () => void
  tone?: 'neutral' | 'muted'
  children: ReactNode
}) {
  const base = 'inline-flex items-center px-2.5 py-1 text-xs font-medium'
  if (!onClick) {
    return (
      <span
        className={cx(
          base,
          'clip-btn border',
          tone === 'muted'
            ? 'border-ink-700 bg-ink-900/70 text-ink-400'
            : 'border-ink-600 bg-ink-850 text-ink-200',
        )}
      >
        {children}
      </span>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cx(
        'tap-48 clip-btn h-9 shrink-0 border px-3.5 text-sm font-medium transition-colors',
        selected
          ? 'border-accent-500 bg-accent-500/15 text-accent-500'
          : 'border-ink-700 bg-ink-850 text-ink-300 hover:border-ink-600 hover:text-ink-100',
      )}
    >
      {children}
    </button>
  )
}

export function StatusChip({ status }: { status: GameStatus }) {
  if (status === 'unresolved') return null
  const meta = STATUS_META[status]
  return (
    <span
      className="clip-btn inline-flex h-6 shrink-0 items-center border px-2.5 text-xs font-semibold whitespace-nowrap"
      style={{
        color: meta.color,
        borderColor: `color-mix(in srgb, ${meta.color} 35%, transparent)`,
        background: `color-mix(in srgb, ${meta.color} 12%, transparent)`,
      }}
    >
      {meta.short}
    </span>
  )
}

/* ------------------------------------------------------------------ layout */

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <h2 className="text-xl font-bold tracking-tight">{children}</h2>
      {hint && <span className="text-sm text-ink-400">{hint}</span>}
    </div>
  )
}

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('clip-card border border-ink-800 bg-ink-900 p-5', className)}>{children}</div>
  )
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div className="clip-card flex flex-col items-center justify-center gap-4 border border-dashed border-ink-700 bg-ink-900/50 px-8 py-16 text-center">
      <div className="space-y-2">
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="mx-auto max-w-sm text-sm leading-relaxed text-ink-300">{body}</p>
      </div>
      {action}
    </div>
  )
}

export function Banner({
  tone = 'warn',
  children,
  onDismiss,
}: {
  tone?: 'warn' | 'error'
  children: ReactNode
  onDismiss?: () => void
}) {
  return (
    <div
      role="status"
      className={cx(
        'clip-card-sm flex items-start gap-3 border px-4 py-3 text-sm',
        tone === 'error'
          ? 'border-skip/40 bg-skip/10 text-skip'
          : 'border-accent-700 bg-accent-700/15 text-accent-400',
      )}
    >
      <div className="flex-1">{children}</div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 px-1 opacity-70 hover:opacity-100"
        >
          ✕
        </button>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ dialog */

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const restoreTo = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    restoreTo.current = document.activeElement as HTMLElement | null

    const focusables = () =>
      Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => !el.hasAttribute('disabled'))

    focusables()[0]?.focus()

    // Focus must be trapped, not merely moved: a dialog the keyboard can tab
    // out of is one a screen-reader user cannot tell they are still inside.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const items = focusables()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      restoreTo.current?.focus?.()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/75" onClick={onClose} role="presentation" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="clip-card relative z-10 flex max-h-[85vh] w-full max-w-lg flex-col border border-ink-700 bg-ink-900"
      >
        <header className="flex items-center justify-between border-b border-ink-800 px-5 py-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            ✕
          </IconButton>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <footer className="border-t border-ink-800 px-5 py-4">{footer}</footer>}
      </div>
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-sm text-ink-400">
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-ink-700 border-t-accent-500"
      />
      {label}
    </div>
  )
}
