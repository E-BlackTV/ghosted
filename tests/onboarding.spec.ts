import { expect, test } from '@playwright/test'

test('Startseite zeigt Onboarding ohne Beispieldaten', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Willkommen bei Ghosted.' })).toBeVisible()
  await expect(page.getByText('Demo', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('navigation')).toHaveCount(0)
})

test('Einladungslink öffnet den geführten Einstieg', async ({ page, request }) => {
  await page.goto('/#einladung=11111111-1111-4111-8111-111111111111')
  await expect(page.getByRole('heading', { name: 'Du bist eingeladen.' })).toBeVisible()
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest.shortcuts).toEqual([
    { name: 'Verlauf', url: '/#verlauf' },
    { name: 'Check-in', url: '/#check-in' },
  ])
  expect((await request.get('/sw.js')).ok()).toBe(true)
})
