import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import type { GameStatus, Sentiment } from '../types'
import { SENTIMENT_META, STATUS_META } from './theme'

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
  danger: 'bg-danger/15 text-danger hover:bg-danger/25 border border-danger/30',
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
  compact = false,
  children,
}: {
  selected?: boolean
  onClick?: () => void
  tone?: 'neutral' | 'muted'
  compact?: boolean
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
        'tap-48 clip-btn h-9 shrink-0 border font-medium transition-colors',
        compact ? 'px-1 text-[11px]' : 'px-3.5 text-sm',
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

export function SentimentChip({ sentiment }: { sentiment?: Sentiment }) {
  if (!sentiment) return null
  const meta = SENTIMENT_META[sentiment]
  return (
    <span
      className="clip-btn inline-flex h-6 shrink-0 items-center border px-2.5 text-xs font-semibold whitespace-nowrap"
      style={{
        color: meta.color,
        borderColor: `color-mix(in srgb, ${meta.color} 35%, transparent)`,
        background: `color-mix(in srgb, ${meta.color} 12%, transparent)`,
      }}
    >
      {meta.label}
    </span>
  )
}

/* ------------------------------------------------------------------ layout */

export function SectionTitle({
  children,
  hint,
  as: Heading = 'h1',
}: {
  children: ReactNode
  hint?: ReactNode
  as?: 'h1' | 'h2' | 'h3'
}) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <Heading className="text-xl font-bold tracking-tight">{children}</Heading>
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
        <h2 className="text-lg font-semibold">{title}</h2>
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
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
      className={cx(
        'clip-card-sm flex items-start gap-3 border px-4 py-3 text-sm',
        tone === 'error'
          ? 'border-danger/40 bg-danger/10 text-danger'
          : 'border-accent-700 bg-accent-700/15 text-accent-400',
      )}
    >
      <div className="flex-1">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-my-2 -mr-2 inline-flex h-12 w-12 shrink-0 items-center justify-center opacity-70 hover:opacity-100"
        >
          <span aria-hidden="true">&times;</span>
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
  const titleId = useId()
  const closeFromEffect = useEffectEvent(onClose)

  useEffect(() => {
    if (!open) return
    restoreTo.current = document.activeElement as HTMLElement | null

    const scrollRoot = panelRef.current?.closest<HTMLElement>('main')
    const bodyOverflow = document.body.style.overflow
    const rootOverflow = document.documentElement.style.overflow
    const scrollRootOverflow = scrollRoot?.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    if (scrollRoot) scrollRoot.style.overflow = 'hidden'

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
        closeFromEffect()
        return
      }
      if (e.key !== 'Tab') return
      const items = focusables()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (!panelRef.current?.contains(document.activeElement)) {
        e.preventDefault()
        const destination = e.shiftKey ? last : first
        destination.focus()
      } else if (e.shiftKey && document.activeElement === first) {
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
      document.body.style.overflow = bodyOverflow
      document.documentElement.style.overflow = rootOverflow
      if (scrollRoot) scrollRoot.style.overflow = scrollRootOverflow ?? ''
      restoreTo.current?.focus?.({ preventScroll: true })
    }
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain sm:items-center">
      <div className="absolute inset-0 bg-black/75" onClick={onClose} role="presentation" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="clip-card pb-safe relative z-10 flex max-h-[85vh] w-full max-w-lg flex-col border border-ink-700 bg-ink-900 sm:max-h-[85dvh]"
      >
        <header className="flex items-center justify-between border-b border-ink-800 px-5 py-4">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          <IconButton label="Close" onClick={onClose}>
            <span aria-hidden="true">&times;</span>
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
