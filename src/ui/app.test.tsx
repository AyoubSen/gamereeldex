/**
 * @vitest-environment jsdom
 *
 * Render smoke tests.
 *
 * The model tests cover the scoring; these cover the wiring. They exist because
 * every failure mode they catch — a bad hook order, a missing provider, a store
 * boot path that throws on a fresh device — is invisible to both `tsc` and the
 * model suite, and shows up as a blank screen in front of a real person.
 *
 * They deliberately drive the app the way someone would: through the calibration
 * round and into the deck, against the offline catalogue.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { StoreProvider } from '../store/store'
import { clearAll } from '../data/cache'
import { Shell } from './Shell'
import { swipeDirection } from './deck/DeckCard'

let container: HTMLDivElement
let root: Root

beforeEach(async () => {
  // fake-indexeddb persists for the lifetime of the module, so without this
  // every test after the first boots already onboarded and the flow under test
  // never runs.
  await clearAll()

  // React 19 reads this to decide whether it is in a test environment.
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

/** Renders and lets the store's async boot settle. */
async function mount() {
  await act(async () => {
    root.render(
      <StoreProvider>
        <Shell />
      </StoreProvider>,
    )
  })
  // The load effect awaits IndexedDB; one more tick lets its setState land.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
}

const text = () => container.textContent ?? ''

const recommendationNames = () =>
  [...container.querySelectorAll<HTMLButtonElement>('button[aria-label^="View details for "]')].map(
    (button) => button.getAttribute('aria-label')!.replace('View details for ', ''),
  )

function buttonWith(label: string): HTMLButtonElement {
  const buttons = [...container.querySelectorAll('button')]
  const want = label.toLowerCase()
  const textOf = (b: Element) =>
    (b.textContent ?? '').trim().toLowerCase().replace(/^[←→↑?]+\s*/, '')

  // Exact first. "You" and "For you" are both real tabs, and a substring match
  // silently picks the wrong one.
  const found = buttons.find((b) => textOf(b) === want) ?? buttons.find((b) => textOf(b).includes(want))

  if (!found) throw new Error(`No button matching "${label}". Saw: ${text().slice(0, 300)}`)
  return found as HTMLButtonElement
}

const click = async (el: HTMLElement) => {
  await act(async () => {
    el.click()
    await new Promise((r) => setTimeout(r, 30))
  })
}

async function markPlayedSome() {
  await click(buttonWith('Played'))
  await click(buttonWith('Played some'))
  await click(buttonWith('Skip for now'))
}

describe('app', () => {
  it('boots to onboarding on a fresh device without throwing', async () => {
    await mount()
    expect(text()).toContain('Rebuild what you have played')
  })

  it('can skip straight to the deck', async () => {
    await mount()
    await click(buttonWith('Skip'))
    // The deck's action row is the load-bearing bit — if the store or the
    // ranking pass threw, this is empty.
    expect(text()).toContain('in the queue')
    expect(text()).toContain('Played')
    expect(text()).toContain('Not played')
  })

  it('deals actual cards from the offline catalogue', async () => {
    await mount()
    await click(buttonWith('Skip'))
    const queue = /(\d+) in the queue/.exec(text())
    expect(queue).toBeTruthy()
    expect(Number(queue![1])).toBeGreaterThan(20)
  })

  it('answering a card advances the deck', async () => {
    await mount()
    await click(buttonWith('Skip'))
    const before = Number(/(\d+) in the queue/.exec(text())![1])

    await markPlayedSome()

    const after = Number(/(\d+) in the queue/.exec(text())![1])
    expect(after).toBe(before - 1)
  })

  it('keeps the already-visible next card on top when the viewer refits', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 9; i++) await click(buttonWith('Not played'))

    const next = container.querySelectorAll('article h2')[1]?.textContent
    expect(next).toBeTruthy()
    await click(buttonWith('Not played'))

    expect(container.querySelector('.deck-card-live h2')?.textContent).toBe(next)
  })

  it('saves progress and sentiment as one undoable answer', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await click(buttonWith('Played'))
    await click(buttonWith('Completed'))
    expect(document.activeElement).toBe(buttonWith('Loved'))
    await click(buttonWith('Loved'))
    await click(buttonWith('Library'))

    expect(text()).toContain('Completed')
    expect(text()).toContain('Loved')
    expect(text()).toContain('1 answered')

    await click(buttonWith('Deck'))
    await click(buttonWith('Undo'))
    await click(buttonWith('Library'))
    expect(text()).toContain('0 answered')
  })

  it('cancels played refinement without recording an answer', async () => {
    await mount()
    await click(buttonWith('Skip'))
    const before = Number(/(\d+) in the queue/.exec(text())![1])
    await click(buttonWith('Played'))
    await click(buttonWith('Cancel'))

    expect(Number(/(\d+) in the queue/.exec(text())![1])).toBe(before)
    await click(buttonWith('Library'))
    expect(text()).toContain('0 answered')
  })

  it('explains ambiguous lifecycle choices where they are selected', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await click(buttonWith('Played'))

    expect(text()).toContain('Played part of it; no decision about continuing.')
    expect(text()).toContain('Taking a break and plan to return.')

    await click(buttonWith('Cancel'))
    await click(buttonWith('Details'))
    expect(text()).toContain("Not sure whether you've played it.")
  })

  it('undo puts the card back', async () => {
    await mount()
    await click(buttonWith('Skip'))
    const before = Number(/(\d+) in the queue/.exec(text())![1])

    await markPlayedSome()
    await click(buttonWith('Undo'))

    expect(Number(/(\d+) in the queue/.exec(text())![1])).toBe(before)
  })

  it('commits one answer when button and keyboard inputs overlap', async () => {
    await mount()
    await click(buttonWith('Skip'))

    await act(async () => {
      buttonWith('Played').click()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    await click(buttonWith('Played some'))
    await click(buttonWith('Skip for now'))
    await click(buttonWith('Undo'))
    await click(buttonWith('Library'))

    expect(text()).toContain('0 answered')
  })

  it('ignores keyboard auto-repeat after one answer', async () => {
    await mount()
    await click(buttonWith('Skip'))
    const before = Number(/(\d+) in the queue/.exec(text())![1])

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', repeat: true }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    expect(Number(/(\d+) in the queue/.exec(text())![1])).toBe(before - 1)
  })

  it('does not treat tiny fast touch movement as a swipe', () => {
    expect(swipeDirection({ x: 12, y: 2 }, { x: 900, y: 0 })).toBeNull()
    expect(swipeDirection({ x: -8, y: 3 }, { x: -900, y: 0 })).toBeNull()
    expect(swipeDirection({ x: 2, y: -12 }, { x: 0, y: -900 })).toBeNull()
    expect(swipeDirection({ x: 25, y: 2 }, { x: 900, y: 0 })).toBe('right')
  })

  it('runs the calibration round and lands on the deck', async () => {
    await mount()
    await click(buttonWith('Start'))

    expect(text()).toContain('Have you played this?')

    // Answer every probe. The round ends when the last one is answered, and
    // the app should be on the deck rather than stuck on a spent question.
    for (let i = 0; i < 30; i++) {
      if (!text().includes('Have you played this?')) break
      await click(buttonWith(i % 3 === 0 ? 'No' : 'Yes'))
    }

    expect(text()).not.toContain('Have you played this?')
    expect(text()).toContain('in the queue')
  })

  it('keeps partial calibration answers when the rest is skipped', async () => {
    await mount()
    await click(buttonWith('Start'))
    await click(buttonWith('Yes'))
    await click(buttonWith('Skip the rest'))
    await click(buttonWith('Library'))

    expect(text()).toContain('1 answered')
  })

  it('reaches every tab without crashing', async () => {
    await mount()
    await click(buttonWith('Skip'))

    for (const tab of ['Library', 'For you', 'You']) {
      await click(buttonWith(tab))
      expect(text().length).toBeGreaterThan(50)
    }

    // The profile screen renders the fitted model, which is the most likely
    // place for a divide-by-zero or an undefined read on a fresh account.
    await click(buttonWith('You'))
    expect(text()).toContain('What we worked out')
  })

  it('For You holds off until there is enough to go on', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await click(buttonWith('For you'))
    expect(text()).toContain('Pick my next game')
    expect(text()).toContain('Not enough to go on yet')
  })

  it('starts a Want to play pick through the existing Playing lifecycle', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await click(buttonWith('Want'))
    await click(buttonWith('For you'))
    await click(buttonWith('Choose for me'))

    expect(text()).toContain('You saved this to play later.')
    await click(buttonWith('Start this'))
    await click(buttonWith('Library'))

    expect(buttonWith('In progress 1')).toBeTruthy()
    expect(text()).toContain('Playing')
    expect(text()).toContain('1 answered')
  })

  it('resumes a paused pick without losing its sentiment', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await click(buttonWith('Played'))
    await click(buttonWith('Paused'))
    await click(buttonWith('Loved'))
    await click(buttonWith('For you'))
    await click(buttonWith('Choose for me'))

    expect(text()).toContain('You loved it.')
    await click(buttonWith('Resume this'))
    await click(buttonWith('Library'))

    expect(text()).toContain('Playing')
    expect(text()).toContain('Loved')
    expect(text()).toContain('1 answered')
  })

  it('does not record another answer when keeping an already-playing pick', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await click(buttonWith('Played'))
    await click(buttonWith('Playing now'))
    await click(buttonWith('Skip for now'))
    await click(buttonWith('For you'))
    await click(buttonWith('Choose for me'))
    await click(buttonWith('Keep playing'))
    await click(buttonWith('Library'))

    expect(text()).toContain('1 answered')
    expect(buttonWith('In progress 1')).toBeTruthy()
  })

  it('moves through picker choices without changing lifecycle data', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await click(buttonWith('Want'))
    await click(buttonWith('Want'))
    await click(buttonWith('For you'))
    await click(buttonWith('Choose for me'))
    await click(buttonWith('Another pick'))
    await click(container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!)
    await click(buttonWith('Library'))

    expect(text()).toContain('2 answered')
    expect(buttonWith('Want to play 2')).toBeTruthy()
  })

  it('starts an existing recommendation from the picker', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 5; i++) await markPlayedSome()
    await click(buttonWith('For you'))
    const before = recommendationNames()
    await click(buttonWith('Choose for me'))

    expect(text()).toContain('Recommended')
    await click(buttonWith('Start this'))
    expect(recommendationNames()).toEqual(before)
    expect(text()).toContain('Now playing')
    await click(buttonWith('Library'))

    expect(text()).toContain('6 answered')
    expect(buttonWith('In progress 1')).toBeTruthy()
  })

  it('keeps every recommendation in place until suggestions are refreshed', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 5; i++) await markPlayedSome()
    await click(buttonWith('For you'))

    const before = recommendationNames()
    expect(before.length).toBeGreaterThan(2)
    await click(buttonWith('Want'))

    expect(recommendationNames()).toEqual(before)
    expect(text()).toContain('Added to Want to play')
    const refresh = buttonWith('New suggestions')
    expect(refresh.className).not.toContain('invisible')

    await click(refresh)
    expect(recommendationNames()).not.toContain(before[0])
  })

  it('keeps recommendation order stable after Played and details actions', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 5; i++) await markPlayedSome()
    await click(buttonWith('For you'))

    const beforePlayed = recommendationNames()
    await click(buttonWith('Played'))
    await click(buttonWith('Played some'))
    await click(buttonWith('Skip for now'))
    expect(recommendationNames()).toEqual(beforePlayed)
    expect(text()).toContain('Played some')

    const available = container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label^="View details for "]',
    )[1]
    expect(available).toBeTruthy()
    const beforeDetails = recommendationNames()
    await click(available!)
    await click(buttonWith('Want to play'))
    await click(container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!)

    expect(recommendationNames()).toEqual(beforeDetails)
    expect(text()).toContain('Added to Want to play')
  })

  it('keeps recommendation order stable after No interest and Dismiss', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 5; i++) await markPlayedSome()
    await click(buttonWith('For you'))

    const beforeNoInterest = recommendationNames()
    await click(buttonWith('No interest'))
    expect(recommendationNames()).toEqual(beforeNoInterest)
    expect(text()).toContain('Not interested')

    await click(buttonWith('Dismiss'))
    expect(recommendationNames()).toEqual(beforeNoInterest)
    expect(text()).toContain('Dismissed')
  })

  it('keeps Not played yet neutral and available to the picker', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 5; i++) await markPlayedSome()
    await click(buttonWith('For you'))

    const before = recommendationNames()
    const first = container.querySelector<HTMLButtonElement>(
      'button[aria-label^="View details for "]',
    )!
    await click(first)
    await click(buttonWith('Not played yet'))
    await click(container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!)

    expect(recommendationNames()).toEqual(before)
    expect(first.textContent).toContain('Not played')
    expect(buttonWith('Want')).toBeTruthy()

    await click(buttonWith('Choose for me'))
    await click(buttonWith('Recommended'))
    expect(text()).toContain('Not played')
    expect(text()).toContain(before[0])
  })

  it('lets an older library answer be corrected', async () => {
    await mount()
    await click(buttonWith('Skip'))
    await markPlayedSome()
    await click(buttonWith('Library'))

    const item = container.querySelector<HTMLButtonElement>('button[aria-label^="View and edit"]')
    expect(item).toBeTruthy()
    await click(item!)
    await click(buttonWith('Not played yet'))

    expect(text()).toContain('Nothing here yet')
  })

  it('returns a cleared library answer to the deck', async () => {
    await mount()
    await click(buttonWith('Skip'))
    const before = Number(/(\d+) in the queue/.exec(text())![1])
    await markPlayedSome()
    await click(buttonWith('Library'))

    const item = container.querySelector<HTMLButtonElement>('button[aria-label^="View and edit"]')
    await click(item!)
    await click(buttonWith('Return to deck'))
    await click(buttonWith('Deck'))

    expect(Number(/(\d+) in the queue/.exec(text())![1])).toBe(before)
    await click(buttonWith('Undo'))
    expect(Number(/(\d+) in the queue/.exec(text())![1])).toBe(before - 1)
  })

  it('shows exact lifecycle counts in library filters', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 2; i++) {
      await click(buttonWith('Played'))
      await click(buttonWith('Completed'))
      await click(buttonWith('Skip for now'))
    }
    await click(buttonWith('Library'))

    expect(buttonWith('Completed 2')).toBeTruthy()
  })

  it('dismisses a recommendation without adding a library answer', async () => {
    await mount()
    await click(buttonWith('Skip'))
    for (let i = 0; i < 5; i++) await markPlayedSome()

    await click(buttonWith('For you'))
    await click(buttonWith('Dismiss'))
    await click(buttonWith('Library'))

    expect(text()).toContain('5 answered')
  })
})
