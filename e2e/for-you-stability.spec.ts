import { expect, test, type Locator, type Page } from '@playwright/test'

async function openRecommendations(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Skip — just show me the deck' }).click()
  await expect(page.getByText(/\d+ in the queue/)).toBeVisible()

  for (let index = 0; index < 5; index++) {
    await page.getByRole('button', { name: 'Mark as played' }).click()
    await page.getByRole('button', { name: 'Played some' }).click()
    await page.getByRole('button', { name: 'Skip for now' }).click()
  }

  await page.getByRole('button', { name: 'For you', exact: true }).click()
  await expect.poll(async () => (await recommendationNames(page)).length).toBeGreaterThan(2)
}

async function recommendationNames(page: Page): Promise<string[]> {
  return page
    .locator('button[aria-label^="View details for "]')
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('aria-label')!.replace('View details for ', '')),
    )
}

async function positions(cards: Locator, count: number) {
  const result: { x: number; y: number }[] = []
  for (let index = 0; index < count; index++) {
    result.push(
      await cards.nth(index).evaluate((card) => {
        const box = card.getBoundingClientRect()
        const scrollRoot = card.closest('main')
        return {
          x: box.x + (scrollRoot?.scrollLeft ?? 0),
          y: box.y + (scrollRoot?.scrollTop ?? 0),
        }
      }),
    )
  }
  return result
}

test('recommendations keep their identity and position after actions and dialogs', async ({ page }) => {
  await openRecommendations(page)
  const cards = page.locator('button[aria-label^="View details for "]')
  const beforeNames = await recommendationNames(page)
  const measured = Math.min(4, beforeNames.length)
  const beforePositions = await positions(cards, measured)

  await page.getByRole('button', { name: 'Want', exact: true }).first().click()
  await expect(page.getByText('Added to Want to play', { exact: true })).toBeVisible()
  expect(await recommendationNames(page)).toEqual(beforeNames)
  expect(await positions(cards, measured)).toEqual(beforePositions)

  await cards.nth(1).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: /^Not played yet/ }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()

  expect(await recommendationNames(page)).toEqual(beforeNames)
  expect(await positions(cards, measured)).toEqual(beforePositions)
  await expect(cards.nth(1).getByText('Not played', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Choose for me' }).click()
  await page.getByRole('button', { name: 'Recommended', exact: true }).click()
  await expect(page.getByRole('dialog').getByText('Not played', { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText(beforeNames[1])
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await page.getByRole('button', { name: 'For you', exact: true }).click()
  const resurfaced = page.getByRole('button', { name: `View details for ${beforeNames[1]}` })
  await expect(resurfaced).toBeVisible()
  await expect(resurfaced.getByText('Not played', { exact: true })).toBeVisible()
})
