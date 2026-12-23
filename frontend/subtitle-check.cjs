// Optional mocked browser check: node subtitle-check.cjs /path/to/playwright-core
const { chromium } = require(process.argv[2] || 'playwright-core')
const { build } = require('esbuild')
const { createServer } = require('node:http')
const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')

;(async () => {
  const bundle = await build({ stdin: { contents: `
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import { PlayerDialog } from './src/components/PlayerDialog.jsx'
    import { remoteKey } from './src/remote.js'
    if (window.testTv) document.documentElement.classList.add('tv')
    var root = createRoot(document.getElementById('app'))
    document.addEventListener('keydown', function (e) { remoteKey(e, function () { root.unmount() }) })
    root.render(<PlayerDialog initialUrl="/direct.mp4" start={120}
      subtitles={{ base:'/torrent', hash:'a'.repeat(40), file:1 }}
      subtitleTitle={{ imdb:'tt1234567', path:'Show.S02E03.mkv' }}
      onClose={function () { root.unmount() }} />)
  `, resolveDir: __dirname, loader: 'jsx' }, bundle: true, write: false })
  const server = createServer((req, res) => {
    if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(bundle.outputFiles[0].contents) }
    else if (req.url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(readFileSync(__dirname + '/assets/app.css')) }
    else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="app"></div><script src="/app.js"></script>') }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  try {
    for (const width of [390, 1366, 1920]) {
      const tv = width === 1920
      const page = await browser.newPage({ viewport: { width, height: 1080 }, ...(tv ? { userAgent: 'SMART-TV Tizen' } : {}) })
      page.setDefaultTimeout(5000)
      const errors = [], calls = []
      let mode = ''
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(tv => {
        window.testTv = tv
        window.tvCenterConfig = { apiBase: 'http://localhost:8787' }
        HTMLMediaElement.prototype.play = function () { return Promise.resolve() }
        HTMLMediaElement.prototype.pause = function () {}
      }, tv)
      await page.route('**/torrent/subs/**', route => route.fulfill({ json: [] }))
      await page.route('**/api/subtitles?**', async route => {
        const url = new URL(route.request().url())
        calls.push(url)
        if (mode === 'missing') return route.fulfill({ status: 503, json: { error: 'SubDL está pendiente de configurar en el servidor.' } })
        if (mode === 'slow') await new Promise(resolve => setTimeout(resolve, 200))
        return route.fulfill({ json: url.searchParams.has('track') ? { text: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHola\n' } : { tracks: [{ id: 'abc/file1', name: 'Show.S02E03.WEB.srt', lang: url.searchParams.get('lang') }] } })
      })
      await page.goto('http://127.0.0.1:' + server.address().port)
      await page.locator('#subtitle-search').waitFor()
      assert.equal(calls.length, 0)
      const original = await page.locator('#player').getAttribute('src')
      await page.locator('#subtitle-search').click()
      await page.getByText('SubDL · Coincidencias', { exact: false }).waitFor()
      assert.equal(calls.length, 1)
      assert.equal(calls[0].searchParams.get('file'), 'Show.S02E03.mkv')
      if (tv) {
        await page.locator('#subtitles').click()
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
      } else {
        await page.locator('#subtitles').focus()
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
      }
      await page.waitForFunction(() => document.querySelectorAll('#player track').length === 1)
      assert.equal(calls.length, 2)
      assert.equal(await page.locator('#player').getAttribute('src'), original)
      const box = await page.locator('#subtitle-controls').boundingBox()
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1)
      if (tv) {
        await page.locator('#subtitle-language').click()
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
      } else {
        await page.locator('#subtitle-language').focus()
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
      }
      await page.waitForFunction(() => document.querySelectorAll('#player track').length === 0)
      assert.equal(await page.locator('#substatus').textContent(), '')
      assert.equal(calls.length, 2)
      await page.locator('#subtitle-search').click()
      await page.getByText('SubDL · Coincidencias', { exact: false }).waitFor()
      assert.equal(calls[2].searchParams.get('lang'), 'en')
      await page.screenshot({ path: '/tmp/tv-subtitles-' + width + '.png' })
      mode = 'missing'
      await page.locator('#subtitle-search').click()
      await page.getByText('SubDL está pendiente de configurar en el servidor.', { exact: true }).waitFor()
      await page.locator('#subtitle-search').focus()
      await page.keyboard.press('ArrowUp')
      assert.ok(await page.evaluate(() => document.activeElement.closest('#vdlg') !== null))
      mode = 'slow'
      await page.locator('#subtitle-search').click()
      await page.getByText('Buscando en SubDL…', { exact: true }).waitFor()
      if (!tv) await page.keyboard.press('Escape')
      if (tv) await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })))
      await page.waitForFunction(() => !document.querySelector('#vdlg'))
      await page.waitForTimeout(300)
      assert.equal(await page.locator('#player track').count(), 0)
      assert.deepEqual(errors, [])
      console.log(width + 'px: lazy search, selection, language, track cleanup and remote/Back passed')
      await page.close()
    }
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
})().catch(error => { console.error(error); process.exitCode = 1 })
