import { chromium, devices, expect, test, webkit, type Page } from '@playwright/test'
import { appendFile } from 'node:fs/promises'
import { createClient } from '@supabase/supabase-js'

const url = process.env.GHOSTED_TEST_LIVE_URL

async function enroll(page: Page, name: string) {
  await page.getByLabel('Dein Name').fill(name)
  await page.getByRole('button', { name: /Profil erstellen/ }).click()
  const code = await page.getByLabel('Zugangscode', { exact: true }).inputValue()
  await page.getByRole('button', { name: 'Code gesichert' }).click()
  return code
}

async function currentUserId(page: Page) {
  return page.evaluate(async () => {
    const key = Object.keys(localStorage).find(item => /^sb-.*-auth-token$/.test(item))
    if (key) return JSON.parse(localStorage.getItem(key)!).user?.id as string | undefined
    const response = await fetch('/api/round', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'session' }),
    })
    if (!response.ok) return undefined
    return (await response.json()).id as string | undefined
  })
}

test('Freundschaft, Punkte live in beide Richtungen, Check-in und erneute Anmeldung', async () => {
  test.skip(!url, 'GHOSTED_TEST_LIVE_URL muss auf eine konfigurierte Ghosted-Instanz zeigen.')

  const [safari, chrome] = await Promise.all([webkit.launch(), chromium.launch({ channel: 'chrome' })])
  const [a, b] = await Promise.all([
    safari.newPage({ ...devices['iPhone 16 Pro'], viewport: { width: 402, height: 874 } }),
    chrome.newPage({ ...devices['Pixel 7'], viewport: { width: 393, height: 870 } }),
  ])
  a.setDefaultTimeout(15_000)
  b.setDefaultTimeout(15_000)
  const users = new Set<string>()
  const rememberUser = async (page: Page) => {
    const id = await currentUserId(page)
    if (id && !users.has(id)) {
      users.add(id)
      if (process.env.GHOSTED_TEST_IDS_FILE) await appendFile(process.env.GHOSTED_TEST_IDS_FILE, id + '\n', { mode: 0o600 })
    }
  }
  const hosted = process.env.GHOSTED_TEST_HOSTED === '1'
  const suffix = Date.now().toString().slice(-5)
  const firstProfile = `Prüfprofil 1 ${suffix}`
  const secondProfile = `Prüfprofil 2 ${suffix}`

  try {
    if (hosted) {
      // A failed session check must stay distinguishable from a signed-out visitor.
      let failedSessionCheck = false
      await a.route('**/api/round', route => {
        if (!failedSessionCheck && route.request().postDataJSON()?.op === 'session') {
          failedSessionCheck = true
          return route.fulfill({ status: 503, json: { error: 'Vorübergehend offline' } })
        }
        return route.continue()
      })
    }
    await a.goto(url!)
    if (hosted) {
      await expect(a.getByRole('alert')).toContainText('Deine Anmeldung konnte gerade nicht geprüft werden.')
      await expect(a.getByText('Demo', { exact: true })).toHaveCount(0)
      await a.getByRole('button', { name: 'Erneut versuchen', exact: true }).click()
      await a.unroute('**/api/round')
    }
    await enroll(a, firstProfile)
    await rememberUser(a)
    const invitation = await a.getByLabel('Einladungslink').inputValue()
    expect(invitation).toContain('#einladung=')
    await a.getByRole('button', { name: 'Schließen' }).click()

    await b.goto(invitation)
    await expect(b.getByRole('heading', { name: 'Du bist eingeladen.' })).toBeVisible()
    const code = await enroll(b, secondProfile)
    await rememberUser(b)
    await expect(a.getByText(secondProfile, { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(b.getByText(firstProfile, { exact: true })).toBeVisible()
    await expect(a.getByText('Live', { exact: true })).toBeVisible({ timeout: 12_000 })
    await expect(b.getByText('Live', { exact: true })).toBeVisible({ timeout: 12_000 })

    await b.getByRole('button', { name: 'An dich' }).click()
    await a.getByRole('button', { name: 'Ghosten' }).click()
    await a.getByLabel('Was war los?').fill(`Eintrag zum Prüfen ${suffix}`)
    await a.getByRole('button', { name: 'Punkte vergeben' }).click()
    await expect(b.getByRole('status')).toContainText('+100 G', { timeout: 9000 })
    await expect(b.getByTestId('score-value')).toContainText('100')

    await a.getByRole('button', { name: 'Abziehen', exact: true }).click()
    await a.getByRole('button', { name: 'War lieb', exact: true }).click()
    await a.getByRole('button', { name: 'Punkte abziehen' }).click()
    await expect(b.getByRole('status')).toContainText('−25 G', { timeout: 9000 })
    await expect(b.getByTestId('score-value')).toContainText('75')

    await b.getByRole('button', { name: 'Ghosten' }).click()
    await b.getByLabel('Was war los?').fill('Revanche')
    await b.getByRole('button', { name: 'Punkte vergeben' }).click()
    await expect(a.getByRole('status')).toContainText('+100 G', { timeout: 9000 })
    await a.getByRole('button', { name: 'An dich' }).click()
    await expect(a.getByTestId('score-value')).toContainText('100')

    await b.getByRole('navigation').getByRole('button', { name: 'Check-in' }).click()
    await b.getByRole('button', { name: 'Mies', exact: true }).click()
    await b.getByLabel(/Deine Notiz/).fill('Private QA Notiz')
    await b.getByRole('button', { name: 'Check-in speichern' }).click()
    await expect(b.getByText('Private QA Notiz')).toBeVisible()
    await expect(b.getByRole('button', { name: 'Gut', exact: true })).toBeEnabled()

    await b.getByRole('button', { name: 'Gut', exact: true }).click()
    await b.getByLabel(/Deine Notiz/).fill('Geteilter Beispielstatus')
    await b.getByRole('switch', { name: /Mit Freunden teilen/ }).check()
    await b.getByRole('button', { name: 'Check-in speichern' }).click()
    await expect(b.getByText('Gerade geteilt')).toBeVisible()

    await a.getByRole('navigation').getByRole('button', { name: 'Freunde' }).click()
    await expect(a.getByText('Geteilter Beispielstatus')).toBeVisible({ timeout: 12_000 })
    await expect(a.getByText('Private QA Notiz')).toHaveCount(0)

    if (hosted) {
      await b.getByRole('button', { name: 'Profil öffnen' }).click()
      await b.getByRole('button', { name: 'Gerät verbinden', exact: true }).click()
      const deviceCode = await b.getByLabel('Gerätecode', { exact: true }).inputValue()
      await b.getByRole('button', { name: 'Fertig', exact: true }).click()
      const device = await safari.newPage({ ...devices['iPhone 16 Pro'], viewport: { width: 402, height: 874 } })
      device.setDefaultTimeout(15_000)
      try {
        await device.goto(new URL('/#anmelden', url).href)
        await device.getByLabel('Dein Zugangscode', { exact: true }).fill(deviceCode)
        await device.getByRole('main').getByRole('button', { name: 'Anmelden', exact: true }).click()
        await expect(device.getByText(firstProfile, { exact: true })).toBeVisible()
        await device.getByRole('button', { name: 'An dich' }).click()
        await expect(device.getByTestId('score-value')).toContainText('75')
        expect(await currentUserId(device)).toBe(await currentUserId(b))

        const replay = await device.request.post(new URL('/api/round', url).href, {
          data: { op: 'login', code: deviceCode.replaceAll('-', '') },
        })
        expect(replay.status()).toBe(401)
      } finally {
        await device.close()
      }
    }

    await b.getByRole('button', { name: 'Profil öffnen' }).click()
    await b.getByRole('button', { name: 'Abmelden' }).click()
    await b.getByRole('button', { name: 'Mit Code anmelden' }).click()
    await b.getByLabel('Dein Zugangscode', { exact: true }).fill(code)
    await b.getByRole('main').getByRole('button', { name: 'Anmelden', exact: true }).click()
    await expect(b.getByText(firstProfile, { exact: true })).toBeVisible()
    await b.getByRole('button', { name: 'An dich' }).click()
    await expect(b.getByTestId('score-value')).toContainText('75')
  } finally {
    await Promise.allSettled([rememberUser(a), rememberUser(b)])
    await Promise.allSettled([safari.close(), chrome.close()])
    const dbUrl = process.env.GHOSTED_TEST_SUPABASE_URL
    const secret = process.env.GHOSTED_TEST_SUPABASE_SECRET
    if (dbUrl && secret) {
      const admin = createClient(dbUrl, secret, { auth: { persistSession: false, autoRefreshToken: false } })
      await Promise.all(Array.from(users, id => admin.auth.admin.deleteUser(id)))
    }
  }
})
