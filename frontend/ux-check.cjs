// Optional browser tooling, kept outside the app dependencies:
// node frontend/ux-check.cjs /path/to/playwright-core (serve frontend/ on port 8000).
const { chromium } = require(process.argv[2] || 'playwright-core')
const assert = require('node:assert/strict')

;(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  try {
    for (const width of [390, 768, 1366, 1920]) {
      const tv = width === 1920
      const page = await browser.newPage({ viewport: { width, height: 1080 }, ...(tv ? { userAgent: 'SMART-TV Tizen' } : {}) })
      page.setDefaultTimeout(5000)
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      if (tv) await page.addInitScript(() => {
        window.hiddenCalls = 0
        window.tizen = { application: { getCurrentApplication() { return { hide() { window.hiddenCalls++ } } } } }
      })
      await page.route('**/*', route => {
        if (new URL(route.request().url()).host === '127.0.0.1:8000') return route.continue()
        return route.fulfill({ json: { items: [], profiles: [], progress: [], sources: [] } })
      })
      await page.goto('http://127.0.0.1:8000/')
      await page.waitForSelector('#q')
      assert.equal(await page.locator('#type').isVisible(), width < 768)
      assert.equal(await page.locator('.filters-button').isVisible(), width < 768)
      await page.locator('#q').hover()
      await page.focus('#q')
      assert.equal(await page.locator('#q').evaluate(input => input.readOnly), tv)
      if (tv) {
        await page.keyboard.press('Enter')
        await page.keyboard.type('Matrix')
        await page.keyboard.press('Escape')
        assert.equal(await page.locator('#q').inputValue(), 'Matrix')
        assert.equal(await page.locator('#q').evaluate(input => input.readOnly), true)
        await page.keyboard.press('Escape')
        assert.equal(await page.locator('#q').inputValue(), '')
        await page.keyboard.press('Escape')
        await page.waitForSelector('#xdlg')
        assert.equal(await page.evaluate(() => document.activeElement.id), 'xstay')
        await page.keyboard.press('Escape')
        assert.equal(await page.evaluate(() => hiddenCalls), 0)

        await page.focus('#quality')
        await page.keyboard.press('ArrowDown')
        assert.equal(await page.locator('#selectdlg').count(), 0)
        await page.click('#quality')
        await page.keyboard.press('ArrowDown')
        assert.equal(await page.evaluate(() => document.activeElement.textContent), '4K')
        assert(!page.url().includes('calidad='))
        await page.keyboard.press('Escape')
        assert.equal(await page.evaluate(() => document.activeElement.id), 'quality')
        await page.keyboard.press('Enter')
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
        assert.match(page.url(), /calidad=4k/)
        await page.click('#settings')
        await page.click('#view')
        assert.equal(await page.locator('[role=option]').count(), 2) // Unavailable profile lists are skipped.
        await page.keyboard.press('Escape')
        assert(await page.locator('#hpanel').isVisible())
        await page.click('#seeds')
        for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp')
        assert.equal(await page.evaluate(() => document.activeElement.textContent), '100')
        await page.click('#selectcancel')
        assert.equal((await page.locator('#seeds').innerText()).replace(/\s+/g, ' '), '5 ▾')
        await page.click('#view')
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
        await page.waitForSelector('#downloads-config')
        assert.equal(await page.locator('#hpanel').count(), 0)
        await page.keyboard.press('Escape')
        await page.click('#xleave')
        assert.equal(await page.evaluate(() => hiddenCalls), 1)
      } else {
        if (width < 768) await page.getByRole('button', { name: 'Filtros', exact: true }).click()
        const quality = width < 768 ? page.locator('#fsheet select').nth(1) : page.locator('#quality')
        assert.equal(await quality.evaluate(select => select.tagName), 'SELECT')
        await quality.selectOption('4k')
        if (width < 768) await page.click('#fapply')
        assert.match(page.url(), /calidad=4k/)
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      assert.deepEqual(errors, [])
      await page.screenshot({ path: '/tmp/tv-center-ux-' + width + '.png' })
      console.log('PASS inputs, navigation and selectors at ' + width + (tv ? ' (TV)' : ''))
      await page.close()
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
