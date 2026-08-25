import { expect, test, type Locator, type Page } from '@playwright/test'

async function openDeck(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Skip — just show me the deck' }).click()
  await expect.poll(() => queueCount(page)).toBeGreaterThan(20)
}

async function queueCount(page: Page): Promise<number> {
  const label = await page.getByText(/\d+ in the queue/).textContent()
  const count = label?.match(/\d+/)?.[0]
  if (!count) throw new Error(`Queue count missing from "${label}"`)
  return Number(count)
}

async function activate(locator: Locator, touch: boolean) {
  if (touch) await locator.tap()
  else await locator.click()
}

test.beforeEach(async ({ page }) => {
  await openDeck(page)
})

test('one tap advances to the already-visible next game', async ({ page }, testInfo) => {
  const before = await queueCount(page)
  const nextTitle = await page.locator('article h2').nth(1).textContent()

  await activate(
    page.getByRole('button', { name: 'Mark as not played yet' }),
    testInfo.project.name === 'mobile-chromium',
  )

  await expect(page.getByText(`${before - 1} in the queue`)).toBeVisible()
  await expect(page.locator('.deck-card-live h2')).toHaveText(nextTitle ?? '')
})

test('viewer refitting does not replace the next card', async ({ page }, testInfo) => {
  const touch = testInfo.project.name === 'mobile-chromium'
  for (let i = 0; i < 9; i++) {
    const before = await queueCount(page)
    await activate(page.getByRole('button', { name: 'Mark as not played yet' }), touch)
    await expect(page.getByText(`${before - 1} in the queue`)).toBeVisible()
  }

  const nextTitle = await page.locator('article h2').nth(1).textContent()
  await activate(page.getByRole('button', { name: 'Mark as not played yet' }), touch)
  await expect(page.locator('.deck-card-live h2')).toHaveText(nextTitle ?? '')
})

test('tiny pointer movement does not register as a swipe', async ({ page }) => {
  const card = page.locator('.deck-card-live')
  const title = await card.getByRole('heading').textContent()
  const before = await queueCount(page)
  const box = await card.boundingBox()
  if (!box) throw new Error('Live deck card has no bounding box')

  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 12, y + 2)
  await page.mouse.up()
  await page.waitForTimeout(300)

  await expect(card.getByRole('heading')).toHaveText(title ?? '')
  expect(await queueCount(page)).toBe(before)
})

test('status selectors explain ambiguous choices', async ({ page }) => {
  await page.getByRole('button', { name: 'Mark as played' }).click()
  await expect(page.getByText('Played part of it; no decision about continuing.')).toBeVisible()
  await expect(page.getByText('Taking a break and plan to return.')).toBeVisible()

  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Details' }).click()
  await expect(page.getByText("Not sure whether you've played it.")).toBeVisible()
})
