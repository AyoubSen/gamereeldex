import { expect, test } from '@playwright/test'

test('picks a saved game and starts it offline', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Skip — just show me the deck' }).click()
  await expect(page.getByText(/\d+ in the queue/)).toBeVisible()

  await page.getByRole('button', { name: 'Mark as want to play' }).click()
  await page.getByRole('button', { name: 'For you', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Pick my next game' })).toBeVisible()

  await page.getByRole('button', { name: 'Choose for me' }).click()
  await expect(page.getByText('You saved this to play later.')).toBeVisible()
  await page.getByRole('button', { name: 'Start this' }).click()

  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.getByRole('button', { name: 'In progress 1' })).toBeVisible()
  await expect(page.getByText('Playing', { exact: true })).toBeVisible()
})
