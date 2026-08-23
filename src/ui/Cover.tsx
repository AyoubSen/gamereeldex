import { useState } from 'react'
import type { Game } from '../types'
import { igdbCoverSrcSet } from '../data/igdb/images'
import { cx } from './primitives'
import { placeholderGradient } from './theme'

/**
 * Cover art with a designed fallback.
 *
 * The fallback is not an error state. Offline mode has no cover art at all, and
 * IGDB's tail is patchy, so a card without art is a normal card — it has to
 * look composed rather than broken, which is why the placeholder carries the
 * game's name rather than an icon.
 */
export function Cover({
  game,
  className,
  priority,
  sizes,
}: {
  game: Game
  className?: string
  priority?: boolean
  sizes?: string
}) {
  const [failedSrc, setFailedSrc] = useState<string>()
  const src = failedSrc === game.coverUrl ? undefined : game.coverUrl

  if (!src) {
    return (
      <div
        className={cx('flex items-center justify-center overflow-hidden p-6', className)}
        style={{ background: placeholderGradient(game.id) }}
        aria-hidden="true"
      >
        <span className="text-center text-lg leading-tight font-bold text-ink-200/80 text-balance">
          {game.name}
        </span>
      </div>
    )
  }

  return (
    <img
      src={src}
      srcSet={game.source === 'igdb' ? igdbCoverSrcSet(game.coverImageId) : undefined}
      alt=""
      draggable={false}
      sizes={sizes ?? '(max-width: 640px) 90vw, 528px'}
      // The first two cards are the ones the player is looking at; everything
      // behind them can wait, and lazy-loading the whole stack makes the top
      // card pop in after the layout has already settled.
      loading={priority ? 'eager' : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      onError={() => setFailedSrc(src)}
      className={cx('object-cover', className)}
    />
  )
}
