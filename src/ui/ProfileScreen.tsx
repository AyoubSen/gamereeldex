import { useRef, useState } from 'react'
import { useStore } from '../store/store'
import { applyBackup, buildBackup, downloadBackup, validateBackup } from '../data/backup'
import { PEAK_AGE, depthCeiling } from '../data/viewer'
import { isOffline } from '../data/providers'
import { Banner, Button, Dialog, Panel, SectionTitle } from './primitives'
import { PLATFORM_LABEL } from './theme'

/**
 * What the app has worked out, stated plainly.
 *
 * The fitted model is shown rather than hidden, because it is doing real work
 * on the player's behalf and an inference they cannot see is one they cannot
 * correct. Every figure is hedged honestly — "around", "seems to" — since these
 * are estimates and presenting them as facts would be a lie about the
 * confidence behind them.
 */
export function ProfileScreen() {
  const store = useStore()
  const { profile, viewer, statuses, pool, persisted, prefs, setPrefs, importState, reset } = store
  const [message, setMessage] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const answered = Object.keys(statuses).length

  const onExport = () => {
    downloadBackup(buildBackup(persisted, pool))
    setMessage('Exported.')
  }

  const onImport = async (file: File) => {
    let parsed: unknown
    try {
      parsed = JSON.parse(await file.text())
    } catch {
      setMessage('That file is not valid JSON.')
      return
    }

    const result = validateBackup(parsed)
    if (!result.ok) {
      setMessage(result.reason)
      return
    }

    // Merge rather than replace: the backup is by definition older than the
    // live session, and overwriting a fresh answer with a stale one is a loss
    // nobody notices until much later.
    const outcome = applyBackup(result.backup, { statuses, history: store.history }, 'merge')
    importState(outcome.statuses, outcome.history, outcome.games)
    setMessage(`Imported. ${outcome.added} new answer${outcome.added === 1 ? '' : 's'}.`)
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-5 pb-nav">
      <SectionTitle hint={`${answered} answered`}>You</SectionTitle>

      {message && <Banner onDismiss={() => setMessage(null)}>{message}</Banner>}

      {store.storageWarning && (
        <Banner tone="error">
          Storage is full, so some of the game data has been cleared to protect your answers. Export
          a backup to be safe.
        </Banner>
      )}

      {/* ---- the fitted model */}
      <Panel className="space-y-4">
        <h3 className="text-sm font-bold tracking-wide text-ink-300 uppercase">What we worked out</h3>

        {viewer.confidence < 0.15 ? (
          <p className="text-sm leading-relaxed text-ink-400">
            Not much yet. Answer more cards and this fills in — it needs both yes and no answers to
            have anything to work with.
          </p>
        ) : (
          <dl className="space-y-3 text-sm">
            {viewer.birthYear > 0 && (
              <Row
                label="Your era"
                value={`around ${viewer.birthYear + PEAK_AGE - 5}–${viewer.birthYear + PEAK_AGE + 5}`}
                note={`The games you recognise cluster there, which usually means being born around ${viewer.birthYear}.`}
              />
            )}
            {viewer.platforms.length > 0 && (
              <Row
                label="What you played on"
                value={viewer.platforms.map((p) => PLATFORM_LABEL[p]).join(', ')}
              />
            )}
            <Row
              label="How deep you go"
              value={describeDepth(viewer.depth)}
              note={`Recognition seems to hold up to about the ${Math.round(depthCeiling(viewer.depth) * 100)}th percentile of obscurity.`}
            />
            <Row label="Confidence" value={`${Math.round(viewer.confidence * 100)}%`} />
          </dl>
        )}
      </Panel>

      {/* ---- taste */}
      {profile.playedCount > 0 && (
        <Panel className="space-y-4">
          <h3 className="text-sm font-bold tracking-wide text-ink-300 uppercase">Your taste</h3>
          <dl className="space-y-3 text-sm">
            <Row label="Played" value={String(profile.playedCount)} />
            {profile.backlogCount > 0 && <Row label="Backlog" value={String(profile.backlogCount)} />}
            {profile.themes.length > 0 && (
              <Row label="Themes" value={profile.themes.slice(0, 4).map((t) => t.name).join(', ')} />
            )}
            {profile.genres.length > 0 && (
              <Row label="Genres" value={profile.genres.slice(0, 4).map((g) => g.name).join(', ')} />
            )}
            {profile.developers.length > 0 && (
              <Row
                label="Studios"
                value={profile.developers.slice(0, 3).map((d) => d.name).join(', ')}
              />
            )}
            {profile.decades.length > 0 && (
              <Row label="Decades" value={profile.decades.slice(0, 3).map((d) => d.decade).join(', ')} />
            )}
          </dl>
        </Panel>
      )}

      {/* ---- settings */}
      <Panel className="space-y-4">
        <h3 className="text-sm font-bold tracking-wide text-ink-300 uppercase">Settings</h3>

        <label className="flex items-center justify-between gap-4 text-sm">
          <span>
            Reduce motion
            <span className="block text-xs text-ink-400">Cards resolve instantly, no fly-out.</span>
          </span>
          <input
            type="checkbox"
            checked={prefs.reduceMotion}
            onChange={(e) => setPrefs({ reduceMotion: e.target.checked })}
            className="h-5 w-5 shrink-0 accent-accent-500"
          />
        </label>

        <div className="border-t border-ink-800 pt-4 text-sm">
          <p className="font-medium">Games database</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-400">
            {isOffline
              ? 'Not configured — running on the built-in catalogue of about 130 games. Set VITE_IGDB_API_URL to use the full catalogue.'
              : 'Connected to IGDB.'}
          </p>
          {!isOffline && (
            <p className="mt-2 text-xs text-ink-500">
              Game data and artwork provided by{' '}
              <a className="underline" href="https://www.igdb.com/" target="_blank" rel="noreferrer">
                IGDB
              </a>
              .
            </p>
          )}
        </div>
      </Panel>

      {/* ---- data */}
      <Panel className="space-y-4">
        <h3 className="text-sm font-bold tracking-wide text-ink-300 uppercase">Your data</h3>
        <p className="text-xs leading-relaxed text-ink-400">
          Everything is stored on this device only. There is no account, which also means there is no
          copy anywhere else — export if you would like one.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onExport} disabled={answered === 0}>
            Export
          </Button>
          <Button onClick={() => fileRef.current?.click()}>Import</Button>
          <Button variant="danger" onClick={() => setConfirmReset(true)}>
            Erase everything
          </Button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void onImport(file)
            e.target.value = ''
          }}
        />
      </Panel>

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Erase everything?"
        footer={
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void reset()}>
              Erase
            </Button>
          </div>
        }
      >
        <p className="text-sm leading-relaxed text-ink-300">
          This deletes your {answered} answer{answered === 1 ? '' : 's'} and the fitted model from
          this device. There is no copy on a server, so this cannot be undone unless you have
          exported a backup.
        </p>
      </Dialog>
    </div>
  )
}

function Row({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="shrink-0 text-ink-400">{label}</dt>
      <dd className="text-right sm:max-w-[65%]">
        <span className="font-medium">{value}</span>
        {note && <span className="mt-0.5 block text-xs leading-relaxed text-ink-500">{note}</span>}
      </dd>
    </div>
  )
}

function describeDepth(depth: number): string {
  if (depth < 0.25) return 'the well-known ones'
  if (depth < 0.45) return 'a bit past the obvious'
  if (depth < 0.7) return 'well off the beaten track'
  return 'deep into the catalogue'
}
