// Serve frontend/ locally, then run with a puppeteer-core path and optional preview origin.
// Every API/metadata request and media event is simulated; no production writes.
const { launch } = require(process.argv[2] || 'puppeteer-core')
const assert = require('node:assert/strict')
const preview = process.argv[3] || 'http://127.0.0.1:8000'
const first = { id: 'tt1000001', title: 'Drama', type: 'movie', year: 2020, rating: 8, genres: ['Drama'] }
const second = { id: 'tt1000002', title: 'Comedia', type: 'movie', year: 2021, rating: 9, genres: ['Comedia'] }

;(async () => {
  const browser = await launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
  try {
    for (const width of [390, 768, 1366, 1920]) {
      const page = await browser.newPage(), requests = [], errors = []
      let attempts = 0
      page.setDefaultTimeout(5000)
      await page.setViewport({ width, height: width < 768 ? 844 : 1080 })
      if (width === 1920) await page.setUserAgent('SMART-TV Tizen')
      page.on('pageerror', e => errors.push(e.message))
      await page.evaluateOnNewDocument(() => {
        localStorage.clear()
        const proto = HTMLMediaElement.prototype
        Object.defineProperties(proto, {
          duration: { get() { return 600 } },
          currentTime: { get() { return this._position || 0 }, set(v) { this._position = v } },
          error: { get() { return this._error || null } },
          paused: { get() { return this._paused !== false } },
          src: { get() { return this._src || '' }, set(v) { this._src = v; this._position = 0; this._error = null; queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))) } }
        })
        const get = Element.prototype.getAttribute
        proto.getAttribute = function (name) { return name === 'src' ? this._src || null : get.call(this, name) }
        proto.removeAttribute = function (name) { if (name === 'src') this._src = ''; else Element.prototype.removeAttribute.call(this, name) }
        proto.play = function () { this._paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); return Promise.resolve() }
        proto.pause = function () { this._paused = true; this.dispatchEvent(new Event('pause')) }
        proto.load = function () {}
      })
      await page.setRequestInterception(true)
      page.on('request', request => {
        const url = new URL(request.url()), path = url.pathname
        const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(data) })
        if (request.method() !== 'GET') throw new Error('Unexpected write: ' + request.url())
        if (path === '/api/media') {
          requests.push(url.href)
          if (url.searchParams.get('page') === '2') return ++attempts === 1 ? json({ error: 'No se pudo cargar la página.' }, 503) : json({ items: [second], next: null })
          return json({ items: [first], next: 2 })
        }
        if (path === '/api/profiles') return json({ profiles: [] })
        if (path.startsWith('/api/')) return json({ items: [], sources: [] })
        if (url.host === new URL(preview).host && (path === '/' || path.startsWith('/assets/') || path.startsWith('/config/'))) return request.continue()
        return request.abort()
      })
      await page.goto(preview + '/?genero=comedy&orden=rating')
      await page.waitForSelector('#more')
      assert.equal(await page.$('#grid .card'), null)
      assert.match(await page.$eval('#catalog-scope', e => e.textContent), /títulos cargados/)
      assert.equal(await page.$eval('#order', e => e.getAttribute('aria-describedby')), 'catalog-scope')
      if (width < 768) {
        await page.click('.filters-button')
        assert.match(await page.$eval('#sheet-scope', e => e.textContent), /títulos cargados/)
        await page.keyboard.press('Escape')
      }
      await page.click('#more')
      await page.waitForSelector('.load-more [role=alert]')
      assert.equal(await page.$eval('#more', e => e.disabled), false)
      assert.equal(await page.$eval('#more', e => e === document.activeElement), true)
      await page.keyboard.press('Enter')
      await page.waitForSelector('#grid .card')
      await page.waitForFunction(() => document.querySelector('#grid .card') === document.activeElement)
      assert.equal(await page.$$eval('#grid .card', es => es.length), 1)
      assert.match(await page.$eval('#grid .card', e => e.getAttribute('aria-label')), /Comedia/)
      assert.equal(await page.$('#more'), null)
      assert.equal(requests.filter(url => new URL(url).searchParams.get('page') === '2').length, 2)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await page.screenshot({ path: '/tmp/tv-catalog-scope-' + width + '.png' })
      if (width < 768) await page.click('#bottom-nav button:last-child')
      else await page.click('#vopen')
      await page.waitForSelector('#vurl')
      assert.equal(await page.$('.player-fullscreen'), null)
      await page.click('#vurl')
      await page.type('#vurl', 'https://media.test/movie.mp4')
      await page.click('.video-submit')
      await page.waitForFunction(() => document.querySelector('#player').src.includes('media.test/movie.mp4'))
      assert(await page.$('#vurl'))
      await page.$eval('#player', v => { v.currentTime = 90; v._error = { code: 2 }; v.dispatchEvent(new Event('error')) })
      await page.waitForFunction(() => document.activeElement.id === 'vretry')
      await page.$eval('#vurl', e => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, 'https://media.test/unsent.mp4')
        e.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await page.click('#vretry')
      await page.waitForFunction(() => !document.querySelector('#vretry'))
      assert.equal(await page.$eval('#player', v => v.src), 'https://media.test/movie.mp4')
      assert.equal(await page.$eval('#player', v => v.currentTime), 90)
      assert.equal(await page.$eval('#vurl', e => e.value), 'https://media.test/unsent.mp4')
      await page.click('.video-submit')
      await page.waitForFunction(() => document.querySelector('#player').src.includes('unsent.mp4'))
      assert.equal(await page.$eval('#player', v => v.currentTime), 0)
      await page.click('#vpause')
      await page.$eval('#player', v => { v.play = () => new Promise((resolve, reject) => { window.rejectPlay = reject }) })
      await page.click('#vpause')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('#vdlg'))
      await page.evaluate(() => window.rejectPlay(Object.assign(new Error('Closed'), { name: 'NotAllowedError' })))
      assert.equal(await page.$('#vdlg'), null)
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS empty genre paging, retry, focus, filter scope and manual URL recovery: ' + width)
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
