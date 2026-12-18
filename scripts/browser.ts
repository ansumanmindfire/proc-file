import assert, { AssertionError } from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, type Browser } from '@playwright/test'
import sharp from 'sharp'
import type { Job } from '@fileproc/shared'

export async function retryFromDashboard(jobId: string): Promise<Job> {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true })
  try {
    const page = await browser.newPage()
    await page.goto('http://localhost:5173')
    const row = page.locator('tr[data-job-id="' + jobId + '"]')
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/api/jobs/' + jobId + '/retry'),
      row.getByRole('button', { name: 'Retry' }).click(),
    ])
    assert.equal(response.status(), 202)
    return await response.json()
  } finally {
    await browser.close()
  }
}

export async function checkDashboard(): Promise<void> {
  const channel = process.env.BROWSER_CHANNEL || 'chrome'
  let browser: Browser | undefined
  let step = `launch ${channel} (set BROWSER_CHANNEL to an installed Chromium browser)`
  try {
    browser = await chromium.launch({ channel, headless: true })
    const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } })
    page.setDefaultTimeout(20_000)
    step = 'open the dashboard on port 5173'
    await page.goto('http://localhost:5173')
    await page.locator('input[type=file]').waitFor({ state: 'attached' })

    for (const ext of ['png', 'jpg', 'pdf']) {
      const file = 'sample.' + ext
      step = 'upload ' + file + ' through the file picker'
      const [created, uploaded] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/uploads'),
        page.waitForResponse(r => r.request().method() === 'PUT'),
        page.locator('input[type=file]').setInputFiles('fixtures/' + file),
      ])
      assert(created.status() === 201, 'Expected a new upload job')
      assert(uploaded.ok(), 'Direct PUT failed with HTTP ' + uploaded.status())
      const { jobId } = await created.json()
      assert(typeof jobId === 'string' && /^[a-f0-9-]{36}$/i.test(jobId), 'Missing or invalid job ID')

      step = `wait for ${file} job ${jobId} to finish`
      const row = page.locator(`tr[data-job-id="${jobId}"]`)
      await row.locator('.badge.completed, .badge.failed').waitFor({ timeout: 90_000 })
      assert(await row.locator('.badge.completed').isVisible(), 'Dashboard reported a failed job')
      step = 'download the result for ' + file
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        row.getByRole('button', { name: 'Download' }).click(),
      ])
      const path = await download.path()
      assert(path, 'The browser did not save the attachment')
      step = 'verify the downloaded result for ' + file
      if (ext === 'pdf') {
        const metadata = JSON.parse(await readFile(path, 'utf8'))
        assert(metadata.pageCount === 3 && metadata.title === 'Three sample pages'
          && metadata.author === 'Fileflow', 'Unexpected PDF metadata')
      } else {
        const { format, width, height } = await sharp(path).metadata()
        assert(format === 'png' && width === 256 && height === 160, 'Expected a 256 × 160 PNG thumbnail')
      }
      console.log(JSON.stringify({ service: 'smoke', jobId, file, msg: 'Verified dashboard download' }))
    }
    step = 'save the dashboard screenshot'
    await mkdir('.tmp', { recursive: true })
    await page.screenshot({ path: '.tmp/dashboard.png' })
  } catch (error) {
    // Playwright errors can include presigned URLs. Only report our own checks and step names.
    const detail = error instanceof AssertionError ? ' — ' + error.message : ''
    throw new Error('Could not ' + step + detail)
  } finally {
    await browser?.close()
  }
}
