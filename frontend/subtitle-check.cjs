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
    var saved = new URLSearchParams(location.search).get('saved')
    root.render(<PlayerDialog initialUrl="/direct.mp4" start={120} settings={saved && JSON.parse(saved)}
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
    await Promise.all([390, 1366, 1920].map(async width => {
      const tv = width === 1920
      const page = await browser.newPage({ viewport: { width, height: 1080 }, ...(tv ? { userAgent: 'SMART-TV Tizen' } : {}) })
      page.setDefaultTimeout(5000)
      const errors = [], calls = [], polls = []
      let mode = '', companions = []
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(tv => {
        window.testTv = tv
        const timeout = window.setTimeout
        window.setTimeout = (run, ms, ...args) => timeout(run, ms === 10000 || ms === 30000 ? 300 : ms, ...args) // translation polls
        window.tvCenterConfig = { apiBase: 'http://localhost:8787' }
        HTMLMediaElement.prototype.play = function () { return Promise.resolve() }
        HTMLMediaElement.prototype.pause = function () {}
      }, tv)
      await page.route('**/torrent/subs/**', route => route.request().url().includes('track=') ? route.fulfill({ status: 500 }) : route.fulfill({ json: companions }))
      await page.route('**/api/subtitles?**', async route => {
        const url = new URL(route.request().url())
        calls.push(url)
        if (mode === 'missing') return route.fulfill({ status: 503, json: { error: 'SubDL está pendiente de configurar en el servidor.' } })
        if (mode === 'translate') {
          if (!url.searchParams.has('track')) return route.fulfill({ json: { tracks: [{ id: 'abc/file2', name: 'Show.S02E03.EN.srt', lang: 'es', translated: true, from: 'ru' }] } })
          polls.push(url)
          if (polls.length === 2) return route.abort() // one failed poll must not stop the updates
          const pending = polls.length === 1 ? 2 : Math.max(0, 4 - polls.length)
          return route.fulfill({ json: { text: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n' + (pending === 2 ? 'Hello' : 'Hola ' + pending) + '\n', pending, total: 2 } })
        }
        if (mode === 'capped') return route.fulfill({ json: { text: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello\n', pending: 2, total: 2, error: 'Límite diario de traducción alcanzado.' } })
        if (mode === 'slow') await new Promise(resolve => setTimeout(resolve, 200))
        return route.fulfill({ json: url.searchParams.has('track') ? { text: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHola\n\n00:00:01.500 --> 00:00:04.000\nQué tal\n\n00:00:07.000 --> 00:00:09.000\nAdiós\n' } : { tracks: [{ id: 'abc/file1', name: 'Show.S02E03.WEB.srt', lang: url.searchParams.get('lang') }] } })
      })
      await page.goto('http://127.0.0.1:' + server.address().port)
      assert(!await page.locator('#subtitle-search').isVisible()) // the tracks panel starts closed
      if (tv) { // remote: OK opens the panel, Down enters it
        await page.locator('#vtracks').focus()
        await page.keyboard.press('Enter')
        await page.locator('#subtitle-search').waitFor()
        await page.keyboard.press('ArrowDown')
        assert.ok(await page.evaluate(() => document.activeElement.closest('#subtitle-controls') !== null))
      } else await page.locator('#vtracks').click()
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
      const times = () => page.evaluate(() => Array.from(document.querySelector('#player track').track.cues || []).map(cue => [cue.startTime, cue.endTime]))
      const press = async (name, count) => {
        await page.getByRole('button', { name }).focus()
        for (let i = 0; i < count; i++) await page.keyboard.press('Enter')
      }
      await page.waitForFunction(() => document.querySelector('#player track').track.cues.length === 3)
      await press('Retrasar subtítulos 0,5', 6)
      await page.getByText('Sincronización: +3,0 s', { exact: true }).waitFor()
      assert.deepEqual(await times(), [[4, 6], [4.5, 7], [10, 12]])
      await page.screenshot({ path: '/tmp/tv-subtitles-sync-' + width + '.png' })
      await press('Retrasar subtítulos 5', 1)
      assert.deepEqual(await times(), [[9, 11], [9.5, 12], [15, 17]])
      await press('Adelantar subtítulos 5', 1)
      await press('Adelantar subtítulos 0,5', 7)
      await page.getByText('Sincronización: -0,5 s', { exact: true }).waitFor()
      assert.deepEqual(await times(), [[0.5, 2.5], [1, 3.5], [6.5, 8.5]])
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
      const choose = async (id, key) => {
        if (tv) await page.locator(id).click()
        else await page.locator(id).focus()
        await page.keyboard.press(key)
        await page.keyboard.press('Enter')
      }
      mode = 'translate'
      await choose('#subtitle-language', 'ArrowUp')
      await page.locator('#subtitle-search').click()
      await page.getByText('SubDL no tiene subtítulos en español. Elige uno en ruso', { exact: false }).waitFor()
      await choose('#subtitles', 'ArrowDown')
      assert.match(await page.locator('#subtitles').textContent(), /Castellano \(traducido del ruso\) · SubDL · Show/)
      await page.getByText('Traduciendo al castellano… 0 %', { exact: false }).waitFor()
      assert.equal(await page.evaluate(() => { // one round trip: the 50 % message below is brief
        const row = document.querySelector('#subtitle-sync'), before = row.textContent
        row.querySelector('button:nth-of-type(3)').click()
        return before
      }), '−5 s−0,5 s+0,5 s+5 sSincronización: 0,0 s') // another subtitle starts unadjusted
      await page.getByText('Traduciendo al castellano… 50 %', { exact: false }).waitFor()
      await page.waitForFunction(() => document.querySelector('#substatus').textContent === '')
      assert.equal(await page.evaluate(() => document.querySelector('#player track').track.cues[0].text), 'Hola 0')
      assert.deepEqual(await times(), [[1.5, 3.5]]) // the adjustment survives translation updates
      assert.equal(await page.locator('#player track').count(), 1)
      assert.equal(polls[0].searchParams.get('translated'), 'ru')
      assert.equal(polls[0].searchParams.get('lang'), 'es')
      assert.match(polls[0].searchParams.get('at'), /^\d+$/)
      await page.waitForTimeout(500)
      assert.equal(polls.length, 4)
      await page.screenshot({ path: '/tmp/tv-subtitles-translated-' + width + '.png' })
      await choose('#subtitles', 'ArrowUp')
      await page.waitForFunction(() => document.querySelectorAll('#player track').length === 0)
      mode = 'capped'
      await page.evaluate(() => new MutationObserver((_, observer) => { // adjusted before the cues load
        if (!document.querySelector('#player track')) return
        observer.disconnect()
        document.querySelector('#subtitle-sync button:nth-of-type(3)').click()
      }).observe(document.querySelector('#player'), { childList: true }))
      await choose('#subtitles', 'ArrowDown')
      await page.getByText('Límite diario de traducción alcanzado.', { exact: true }).waitFor()
      assert.equal(await page.locator('#player track').count(), 1)
      await page.getByText('Sincronización: +0,5 s', { exact: true }).waitFor()
      assert.deepEqual(await times(), [[1.5, 3.5]])
      const before = calls.length
      await page.waitForTimeout(1200)
      assert.ok(calls.length - before <= 2) // a persistent error stops after three attempts
      companions = [{ index: 4, name: 'Movie.eng.srt', lang: 'en' }, { index: 5, name: '3_Spanish.srt', lang: 'und' }]
      await page.getByRole('button', { name: 'Actualizar subtítulos' }).click()
      await page.getByText('El torrent ya trae subtítulos en español', { exact: false }).waitFor()
      assert.equal(await page.locator('#subtitle-search').count(), 0)
      await choose('#subtitles', 'ArrowDown')
      assert.match(await page.locator('#subtitles').evaluate(node => node.selectedOptions ? node.selectedOptions[0].textContent : node.textContent), /es · 3_Spanish/)
      await page.locator('#subtitle-search').waitFor() // it failed to load, so SubDL is offered again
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
      // The last playback's subtitle and timing come back without touching anything.
      mode = ''
      const reopen = async saved => {
        calls.length = polls.length = 0
        await page.goto('http://127.0.0.1:' + server.address().port + '/?saved=' + encodeURIComponent(JSON.stringify(saved)))
      }
      companions = []
      await reopen({ subtitle: 'subdl:abc/file1', subtitleLang: 'en', offset: 2.5 })
      await page.waitForFunction(() => { const track = document.querySelector('#player track'); return track && track.track.cues && track.track.cues.length === 3 })
      assert.deepEqual(await times(), [[3.5, 5.5], [4, 6.5], [9.5, 11.5]])
      assert.deepEqual(calls.map(url => url.searchParams.get('lang')), ['en', 'en'])
      assert.equal(await page.locator('#subtitles').isVisible(), false)
      mode = 'translate'
      await reopen({ subtitle: 'subdl:abc/file2', subtitleLang: 'es' })
      await page.waitForFunction(() => document.querySelector('#player track'))
      assert.equal(polls[0].searchParams.get('at'), '120') // translates from the resume position, not the beginning
      mode = ''
      await reopen({ subtitle: 'subdl:abc/gone', subtitleLang: 'es', offset: 5 })
      await page.waitForFunction(() => /SubDL · Coincidencias/.test(document.querySelector('#subtitle-controls').textContent))
      assert.equal(await page.locator('#player track').count(), 0)
      await reopen({ subtitle: '', subtitleLang: 'es', offset: 0 })
      await page.waitForFunction(() => /No hay subtítulos externos/.test(document.querySelector('#subtitle-controls').textContent))
      assert.equal(calls.length, 0) // subtitles left off search nothing
      assert.deepEqual(errors, [])
      console.log(width + 'px: lazy search, selection, language, track cleanup and remote/Back passed')
      await page.close()
    }))
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
})().catch(error => { console.error(error); process.exitCode = 1 })
