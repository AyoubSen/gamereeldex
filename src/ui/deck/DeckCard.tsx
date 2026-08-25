import { animate, motion, useMotionValue, useReducedMotion, useTransform, type PanInfo } from 'motion/react'
import { useEffect, useState } from 'react'
import type { Game, GameStatus } from '../../types'
import { Cover } from '../Cover'
import { Chip } from '../primitives'
import { STATUS_META, alpha, platformSummary, tintOf, yearLabel } from '../theme'

/**
 * One deck card.
 *
 * Three gestures, not four:
 *
 *   right   played
 *   left    not played yet
 *   up      want to play
 *
 * `unsure` is reachable by button and keyboard only. Four directions was tried
 * in the app this descends from and is one too many — down competes with
 * scrolling on every touch device, and the fourth answer is the rarest, so it
 * is the one that gives up its gesture.
 *
 * The card is a real drag target rather than a button with an animation. The
 * answer commits on distance *or* velocity so a quick flick works as well as a
 * deliberate drag.
 */

const SWIPE_DISTANCE = 108
const SWIPE_VELOCITY = 500
const FLICK_MIN_DISTANCE = 24

type Direction = 'right' | 'left' | 'up'

type Point = { x: number; y: number }

const DIRECTION_STATUS: Record<Direction, GameStatus> = {
  right: 'played',
  left: 'not_played',
  up: 'want_to_play',
}

export function swipeDirection(offset: Point, velocity: Point): Direction | null {
  if (Math.abs(offset.y) > Math.abs(offset.x)) {
    if (
      offset.y < -SWIPE_DISTANCE ||
      (offset.y < -FLICK_MIN_DISTANCE && velocity.y < -SWIPE_VELOCITY)
    ) return 'up'
  } else {
    if (
      offset.x > SWIPE_DISTANCE ||
      (offset.x > FLICK_MIN_DISTANCE && velocity.x > SWIPE_VELOCITY)
    ) return 'right'
    if (
      offset.x < -SWIPE_DISTANCE ||
      (offset.x < -FLICK_MIN_DISTANCE && velocity.x < -SWIPE_VELOCITY)
    ) return 'left'
  }
  return null
}

export function DeckCard({
  game,
  index,
  onAnswer,
  reduceMotion,
}: {
  game: Game
  /** Stacked position; 0 is the live card. */
  index: number
  onAnswer: (gameId: string, status: GameStatus, delay: number) => boolean
  reduceMotion: boolean
}) {
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const [flying, setFlying] = useState<Direction | null>(null)
  const systemReducedMotion = useReducedMotion()
  const shouldReduceMotion = reduceMotion || systemReducedMotion

  const rotate = useTransform(x, [-260, 0, 260], [-11, 0, 11])
  const rightOpacity = useTransform(x, [30, 130], [0, 1])
  const leftOpacity = useTransform(x, [-130, -30], [1, 0])
  const upOpacity = useTransform(y, [-130, -30], [1, 0])

  const isLive = index === 0
  const tint = tintOf(game)

  // Reset the gesture when this slot is handed a different game. Without it an
  // undo restores a card that is already halfway off screen.
  useEffect(() => {
    x.set(0)
    y.set(0)
    setFlying(null)
  }, [game.id, x, y])

  const commit = (direction: Direction) => {
    if (flying) return
    const status = DIRECTION_STATUS[direction]
    const delay = shouldReduceMotion ? 0 : 170
    if (!onAnswer(game.id, status, delay)) return
    setFlying(direction)

    if (shouldReduceMotion) {
      return
    }

    const off = { right: [560, 0], left: [-560, 0], up: [0, -680] }[direction]
    void animate(x, off[0], { duration: 0.24, ease: [0.32, 0, 0.67, 0] })
    void animate(y, off[1], { duration: 0.24, ease: [0.32, 0, 0.67, 0] })
  }

  const onDragEnd = (_: unknown, info: PanInfo) => {
    const { offset, velocity } = info

    // Vertical only wins when it clearly dominates. Otherwise a slightly
    // upward-angled right swipe — which is how most people flick — lands on
    // "want to play" instead of "played".
    const direction = swipeDirection(offset, velocity)
    if (direction) return commit(direction)

    if (shouldReduceMotion) {
      x.set(0)
      y.set(0)
    } else {
      void animate(x, 0, { type: 'spring', stiffness: 420, damping: 34 })
      void animate(y, 0, { type: 'spring', stiffness: 420, damping: 34 })
    }
  }

  return (
    <motion.article
      className={`absolute inset-0 select-none ${isLive ? 'deck-card-live' : ''}`}
      style={{
        x: isLive ? x : 0,
        y: isLive ? y : 0,
        rotate: isLive ? rotate : 0,
        zIndex: 10 - index,
        cursor: isLive ? 'grab' : 'default',
      }}
      initial={shouldReduceMotion ? false : { scale: 0.94, opacity: 0 }}
      animate={{
        scale: 1 - index * 0.035,
        opacity: flying ? 0 : 1,
        y: isLive ? undefined : index * 12,
      }}
      transition={shouldReduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 300, damping: 32 }}
      drag={isLive && !flying}
      dragElastic={0.55}
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      dragMomentum={false}
      onDragEnd={onDragEnd}
      whileDrag={{ cursor: 'grabbing' }}
      aria-hidden={!isLive}
    >
      <div
        className="clip-card relative h-full w-full overflow-hidden border border-ink-700 bg-ink-900"
        style={{
          boxShadow: `0 24px 60px -20px ${alpha(tint, 0.45)}, 0 0 0 1px ${alpha(tint, 0.2)}`,
        }}
      >
        <Cover game={game} priority={index < 2} className="absolute inset-0 h-full w-full" />

        {/* Cards behind the live one are veiled, so the stack reads as depth
            rather than as text ghosting through mid-transition. */}
        {!isLive && <div className="absolute inset-0 bg-ink-950/75" />}

        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(to top, rgba(8,9,11,0.97) 0%, rgba(8,9,11,0.88) 28%, ${alpha(tint, 0.12)} 64%, transparent 100%)`,
          }}
        />

        {isLive && (
          <>
            <Stamp opacity={rightOpacity} status="played" align="left" />
            <Stamp opacity={leftOpacity} status="not_played" align="right" />
            <Stamp opacity={upOpacity} status="want_to_play" align="top" />
          </>
        )}

        <div className={`absolute inset-x-0 bottom-0 p-5 ${isLive ? '' : 'opacity-0'}`}>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <span
              className="clip-btn inline-flex items-center px-2 py-0.5 text-xs font-bold text-ink-950"
              style={{ background: tint }}
            >
              {yearLabel(game)}
            </span>
            {game.platformLabels.length > 0 && <Chip tone="neutral">{platformSummary(game)}</Chip>}
            {game.developer && <Chip tone="muted">{game.developer}</Chip>}
          </div>

          <h2 className="text-2xl leading-[1.12] font-bold tracking-tight text-balance text-white">
            {game.name}
          </h2>

          {(game.themes.length > 0 || game.genres.length > 0) && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {[...game.themes, ...game.genres].slice(0, 3).map((t) => (
                <span
                  key={t}
                  className="clip-btn border px-2 py-0.5 text-xs"
                  style={{
                    borderColor: alpha(tint, 0.35),
                    color: alpha(tint, 0.95),
                    background: alpha(tint, 0.1),
                  }}
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.article>
  )
}

function Stamp({
  opacity,
  status,
  align,
}: {
  opacity: ReturnType<typeof useTransform<number, number>>
  status: Exclude<GameStatus, 'unresolved'>
  align: 'left' | 'right' | 'top'
}) {
  const meta = STATUS_META[status]
  const position = {
    left: 'left-5 top-6 -rotate-12 origin-top-left',
    right: 'right-5 top-6 rotate-12 origin-top-right',
    top: 'left-1/2 top-6 -translate-x-1/2',
  }[align]

  return (
    <motion.div
      style={{ opacity, borderColor: meta.color, color: meta.color }}
      className={`clip-btn pointer-events-none absolute ${position} border-[3px] bg-ink-950/80 px-3 py-1.5 text-sm font-black tracking-widest uppercase`}
    >
      {meta.label}
    </motion.div>
  )
}
