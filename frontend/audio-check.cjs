// Optional: node frontend/audio-check.cjs /path/to/playwright-core
// Mock tracks/streams check interaction, not audio decoding.
const { chromium } = require(process.argv[2] || 'playwright-core')
const { build } = require('esbuild')
const { createServer } = require('node:http')
const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const path = require('node:path')

;(async () => {
  const result = await build({ stdin: { contents: `
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import { PlayerDialog } from './src/components/PlayerDialog.jsx'
    import { remoteKey } from './src/remote.js'
    if (window.testTv) document.documentElement.classList.add('tv')
    var root = createRoot(document.getElementById('app'))
    document.addEventListener('keydown', function (e) { remoteKey(e, function () { root.unmount() }) })
    var hls = location.search === '?hls', auto = /auto/.test(location.search), saved = /saved/.test(location.search)
    root.render(<PlayerDialog initialUrl="/direct.mp4" start={120} audio={saved ? 0 : 1} settings={saved ? { subtitle:'4', offset:1, audio:{ device:1, lang:'en' } } : null}
      audioTracks={auto ? [{lang:'spa'}, {lang:'eng'}] : hls ? [{lang:'spa',title:'Castellano'}, {lang:'eng',title:'English'}, {lang:'spa',title:'Latino'}] : null}
      subtitles={hls ? {base:'/torrent',hash:'a'.repeat(40),file:1} : null}
      onProgress={function (position, duration, settings) { window.reports.push(position); window.settings = settings }} onClose={function () { root.unmount() }} />)
  `, resolveDir: __dirname, loader: 'jsx' }, bundle: true, write: false })
  const server = createServer((req, res) => {
    if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(result.outputFiles[0].contents) }
    else if (req.url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(readFileSync(path.join(__dirname, 'assets/app.css'))) }
    else { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="app"></div><script src="/app.js"></script>') }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  try {
    for (const width of [390, 1366, 1920]) {
      for (const mode of ['native', 'hls', 'unsupported', 'auto', 'auto-unsupported', 'saved']) {
        const tv = width === 1920 && mode !== 'hls'
        const page = await browser.newPage({ viewport: { width, height: 1080 }, ...(tv ? { userAgent: 'SMART-TV Tizen' } : {}) })
        page.setDefaultTimeout(5000)
        const errors = []
        page.on('pageerror', e => errors.push(e.message))
        await page.addInitScript(({ tv, mode }) => {
          window.testTv = tv
          window.reports = []
          const tracks = new EventTarget()
          tracks[0] = { language: 'spa', label: 'Castellano', enabled: true }
          tracks[1] = { language: 'eng', label: 'English', enabled: false }
          tracks.length = 2
          window.tracks = tracks
          const proto = HTMLMediaElement.prototype
          Object.defineProperties(proto, {
            audioTracks: { get() { return mode.endsWith('unsupported') ? undefined : tracks } },
            readyState: { get() { return this._src ? 1 : 0 } },
            duration: { get() { return 600 } },
            paused: { get() { return this._paused !== false } },
            currentTime: { get() { return this._time || 0 }, set(value) { this._time = value } },
            src: { get() { return new URL(this.getAttribute('src') || '', location.href).href }, set(value) {
              this._src = value
              this._time = 0
              this._paused = true
              this.dispatchEvent(new Event('emptied'))
              queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
            } }
          })
          const getAttribute = Element.prototype.getAttribute
          proto.getAttribute = function (name) { return name === 'src' ? this._src || null : getAttribute.call(this, name) }
          proto.removeAttribute = function (name) { if (name === 'src') this._src = null; else Element.prototype.removeAttribute.call(this, name) }
          proto.canPlayType = () => 'probably'
          proto.play = function () { this._paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); return Promise.resolve() }
          proto.pause = function () { this._paused = true; this.dispatchEvent(new Event('pause')) }
          proto.load = function () {}
          window.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ gstreamer: { works: true } }) })
        }, { tv, mode })
        await page.goto(`http://127.0.0.1:${server.address().port}/${mode === 'native' || mode === 'unsupported' ? '' : '?' + mode}`)
        await page.waitForFunction(() => document.querySelector('#player').currentTime === 120)
        const select = page.locator('#vaudio')
        if (mode === 'saved') { // no probe: the remembered track comes back and a new choice is reported with the other settings
          await page.waitForFunction(() => !tracks[0].enabled && tracks[1].enabled)
          await page.locator('#vtracks').click()
          if (tv) { await select.click(); await page.locator('#selectdlg [role=option]').nth(0).click() }
          else await select.selectOption('0')
          await page.locator('#vclose').click()
          assert.deepEqual(await page.evaluate(() => JSON.parse(JSON.stringify(settings))), { subtitle: '4', offset: 1, audio: { device: 0, lang: 'spa' } })
          assert.deepEqual(errors, [])
          await page.close()
          console.log(`${width}px ${mode}: passed`)
          continue
        }
        if (mode.startsWith('auto')) { // starts on the probed track of the chosen language, or says it could not
          if (mode === 'auto') {
            await page.waitForFunction(() => !tracks[0].enabled && tracks[1].enabled)
            assert.equal(await page.locator('#audio-controls [role=status]').innerText(), '')
            await page.evaluate(() => { tracks[0].enabled = true; tracks[1].enabled = false; tracks.dispatchEvent(new Event('change')) })
            assert.deepEqual(await page.evaluate(() => [tracks[0].enabled, tracks[1].enabled]), [true, false]) // only once
          } else await page.getByText('suena otra pista', { exact: false }).waitFor() // visible with the panel closed
          assert.deepEqual(errors, [])
          await page.close()
          console.log(`${width}px ${mode}: passed`)
          continue
        }
        assert(!await select.isVisible()) // the tracks panel starts closed
        await page.locator('#vtracks').click()
        if (mode === 'unsupported') {
          assert(await select.isDisabled())
          assert.match(await page.locator('#audio-controls').innerText(), /No hay pistas/)
        } else {
          const choose = async index => {
            if (tv) { await select.click(); await page.locator('#selectdlg [role=option]').nth(index).click() }
            else await select.selectOption(String(index))
          }
          await choose(mode === 'hls' ? 2 : 1)
          await page.waitForFunction(() => document.querySelector('#player').currentTime === 120)
          if (mode === 'hls') assert.match(await page.locator('#player').evaluate(v => v.src), /audio=2/)
          else assert.deepEqual(await page.evaluate(() => [tracks[0].enabled, tracks[1].enabled]), [false, true])
          assert.equal(await page.locator('#player').evaluate(v => v.paused), false)
          await page.locator('#vpause').click()
          await page.locator('#player').evaluate(v => { v.currentTime = 240 })
          await choose(0)
          await page.waitForFunction(() => document.querySelector('#player').currentTime === 240)
          assert.equal(await page.locator('#player').evaluate(v => v.paused), true)
          if (mode === 'hls') {
            assert(!/audio=/.test(await page.locator('#player').evaluate(v => v.src)))
            await page.locator('#player').evaluate(v => v.dispatchEvent(new Event('error')))
            await page.waitForFunction(() => document.querySelector('#player').getAttribute('src').endsWith('/direct.mp4'))
            assert.equal(await page.locator('#player').evaluate(v => v.currentTime), 240)
            assert.equal(await page.locator('#player').evaluate(v => v.paused), true)
            assert.equal(await select.locator('option').count(), 2)
          }
          if (tv) {
            await select.focus()
            await page.keyboard.press('Enter')
            await page.keyboard.press('ArrowDown')
            await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })))
            assert.equal(await page.evaluate(() => document.activeElement.id), 'vaudio')
            assert(await page.locator('#vdlg').isVisible())
          }
        }
        if (mode === 'native') {
          await page.evaluate(() => { tracks[2] = {language:'fra', label:'Français', enabled:false}; tracks.length = 3; tracks.dispatchEvent(new Event('addtrack')) })
          if (tv) {
            await select.click()
            await page.waitForFunction(() => document.querySelector('#selectdlg').textContent.includes('Français'))
            await page.keyboard.press('Escape')
          } else await page.waitForFunction(() => document.querySelector('#vaudio').textContent.includes('Français'))
        }
        await page.locator('#vfullscreen').click()
        assert(await select.isVisible())
        assert(await select.evaluate(el => el.getBoundingClientRect().right <= innerWidth))
        if (mode === 'native') await page.screenshot({path: `/tmp/tv-center-audio-${width}.png`})
        await page.keyboard.press('Escape')
        assert(await page.locator('#vdlg').isVisible())
        if (!tv) {
          await page.locator('#vurl').fill('/another.mp4')
          await page.locator('.video-submit').click()
          await page.waitForFunction(() => document.querySelector('#player').src.endsWith('/another.mp4'))
          assert(!await page.locator('#vaudio').textContent().then(text => text.includes('Latino')))
        }
        await page.locator('#player').evaluate(v => { window.lastVideo = v })
        await page.locator('#vclose').click()
        assert.equal(await page.locator('#vdlg').count(), 0)
        assert.equal(await page.evaluate(() => lastVideo.getAttribute('src')), null)
        if (mode === 'hls') assert.deepEqual(await page.evaluate(() => settings.audio), { index: 0, lang: 'spa' })
        if (mode === 'hls') assert((await page.evaluate(() => reports)).every(position => position >= 120))
        assert.deepEqual(errors, [])
        await page.close()
        console.log(`${width}px ${mode}: passed`)
      }
    }
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
})().catch(error => { console.error(error); process.exitCode = 1 })
