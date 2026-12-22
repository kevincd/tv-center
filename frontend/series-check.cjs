// Optional browser tooling: serve frontend/ on port 8000, then run with a puppeteer-core path.
// Every API, metadata and TorrServer request is intercepted; media events are simulated.
const { launch } = require(process.argv[2] || 'puppeteer-core')
const assert = require('node:assert/strict')

const title = { id: 'tt1234567', title: 'Serie de prueba', type: 'series', year: 2020, rating: 8, genres: ['Drama'], overview: 'Una serie para comprobar el inicio, la continuación y el cambio de temporada.' }
const videos = [{ season: 1, episode: 1 }, { season: 1, episode: 2 }, { season: 2, episode: 1 }, { season: 2, episode: 2, released: '2999-01-01' }]
const sources = videos.slice(0, 3).map((v, i) => {
  const id = String(i + 1).repeat(40), token = 'S0' + v.season + 'E0' + v.episode
  return { id, imdb: title.id, title: 'Serie ' + token + ' 1080p Castellano AAC H264', magnet: 'magnet:?xt=urn:btih:' + id, seeds: 100, size: 1024 ** 3, token }
})
const alternate = { ...sources[1], id: '4'.repeat(40), magnet: 'magnet:?xt=urn:btih:' + '4'.repeat(40), seeds: 500 }

;(async () => {
  const browser = await launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] })
  try {
    async function open(width, mode = '') {
      const page = await browser.newPage(), requests = [], errors = []
      const state = { release: null, held: null }
      await page.setViewport({ width, height: width < 768 ? 844 : 1080 })
      if (width === 1920) await page.setUserAgent('SMART-TV Tizen')
      page.setDefaultTimeout(5000)
      page.on('pageerror', e => errors.push(e.message))
      await page.evaluateOnNewDocument(() => {
        const proto = HTMLMediaElement.prototype
        Object.defineProperties(proto, {
          duration: { get() { return 600 } },
          currentTime: { get() { return this._position || 0 }, set(v) { this._position = v } },
          paused: { get() { return this._paused !== false } },
          src: { get() { return this._src || '' }, set(v) { this._src = v; queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))) } }
        })
        const getAttribute = Element.prototype.getAttribute
        proto.getAttribute = function (name) { return name === 'src' ? this._src || null : getAttribute.call(this, name) }
        proto.removeAttribute = function (name) { if (name === 'src') this._src = ''; else Element.prototype.removeAttribute.call(this, name) }
        proto.canPlayType = type => type.includes('mpegurl') ? '' : 'probably'
        proto.play = function () { this._paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); return Promise.resolve() }
        proto.pause = function () { this._paused = true; this.dispatchEvent(new Event('pause')) }
        proto.load = function () {}
      })
      await page.setRequestInterception(true)
      page.on('request', request => {
        const url = new URL(request.url()), path = url.pathname
        const json = data => request.respond({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(data) })
        if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'Content-Type' } })
        if (path === '/api/profiles') return json({ profiles: [{ id: 'test', name: 'Pruebas' }] })
        if (path.endsWith('/lists')) return json({ lists: { favorites: [], downloaded: [], wishlist: [] } })
        if (path.endsWith('/progress')) return json({ progress: mode === 'resume' || mode === 'alternate' || mode === 'finale' ? [{ id: sources[1].id, file: 7, path: 'Serie.S01E02.mp4', position: 120, duration: 600, finished: mode === 'finale' }] : [] })
        if (path.startsWith('/api/profiles/') && request.method() !== 'GET') { requests.push({ path, data: JSON.parse(request.postData()) }); return json({}) }
        if (path === '/api/media/' + title.id) return json({ item: title })
        if (path.endsWith('/torrents') && path.startsWith('/api/')) return json({ items: mode === 'missing' ? [sources[0]] : mode === 'alternate' ? sources.concat(alternate) : sources })
        if (path.startsWith('/api/media')) return json({ items: [title] })
        if (path.startsWith('/api/')) return json({ sources: [] })
        if (url.hostname === 'v3-cinemeta.strem.io') return json({ meta: path.includes('/series/') ? { ...title, name: title.title, videos } : null })
        if (path === '/torrent/torrents') {
          const data = JSON.parse(request.postData()), source = sources.find(s => s.magnet === data.link)
          requests.push({ path, data })
          const respond = () => json({ hash: source.id, title: source.title })
          if (mode === 'cancel' && source === sources[1]) { state.release = respond; state.held(); return }
          return respond()
        }
        if (path === '/torrent/stream') {
          const source = sources.find(s => s.id === url.searchParams.get('link'))
          return json({ hash: source.id, file_stats: [{ id: 7, path: mode === 'mismatch' ? 'Other.S09E09.mp4' : 'Serie.' + source.token + '.mp4', length: 1024 }] })
        }
        if (path.startsWith('/torrent/subs/')) return json([])
        if (url.host === '127.0.0.1:8000' && (path === '/' || path.startsWith('/assets/') || path.startsWith('/config/'))) return request.continue()
        return request.abort()
      })
      await page.goto('http://127.0.0.1:8000/?titulo=' + title.id)
      await page.waitForSelector('.drawer-episodes li button')
      await page.waitForFunction(() => !document.querySelector('.drawer-play').disabled)
      await page.$eval('.drawer', e => Promise.all(e.getAnimations().map(a => a.finished)))
      return { page, requests, errors, state }
    }
    async function playing(page, index) {
      await page.waitForFunction(hash => document.querySelector('#player')?.src.includes(hash), {}, sources[index].id)
    }
    async function end(page) {
      await page.$eval('#player', v => { v.currentTime = v.duration; v.dispatchEvent(new Event('ended')) })
    }
    for (const width of [390, 768, 1366, 1920]) {
      const { page, requests, errors } = await open(width)
      assert.match(await page.$eval('.drawer-play', e => e.textContent), /Empezar · T1 · E1/)
      if (width === 1920) {
        await page.click('#mseason')
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('Enter')
      } else await page.select('#mseason', '2')
      assert.match(await page.$eval('.drawer-play', e => e.textContent), /Reproducir · T2 · E1/)
      assert.equal(await page.$$eval('.drawer-episodes [aria-pressed=true]', es => es.length), 1)
      if (width === 1920) {
        await page.click('#mseason')
        await page.keyboard.press('ArrowUp')
        await page.keyboard.press('Enter')
      } else await page.select('#mseason', '1')
      assert.match(await page.$eval('.drawer-play', e => e.textContent), /T1 · E1/)
      await page.click('.drawer-play')
      await playing(page, 0)
      await page.click('#vfullscreen')
      await end(page)
      await page.waitForSelector('#vnext')
      assert.equal(await page.$eval('#vnext', e => e === document.activeElement), true)
      assert.equal(requests.filter(r => r.path === '/torrent/torrents').length, 1)
      await page.screenshot({ path: '/tmp/tv-series-next-' + width + '.png' })
      await page.keyboard.press('Enter')
      await playing(page, 1)
      await end(page)
      await page.waitForFunction(() => document.querySelector('#vnext')?.textContent.includes('T2 · E1'))
      await page.keyboard.press('Enter')
      await playing(page, 2)
      await end(page)
      assert.equal(await page.$('#vnext'), null)
      assert.equal(await page.$eval('#vform', e => e.scrollWidth <= e.clientWidth), true)
      assert(requests.filter(r => r.path.includes('/progress/')).every(r => Object.keys(r.data).sort().join() === 'duration,path,position'))
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('#vdlg'))
      assert.deepEqual(errors, [])
      await page.screenshot({ path: '/tmp/tv-series-' + width + '.png' })
      await page.close()
      console.log('PASS start, season switch, next episode, season finale, end of series and Back: ' + width)
    }
    for (const mode of ['resume', 'alternate', 'finale', 'missing', 'mismatch', 'cancel']) {
      const { page, requests, errors, state } = await open(1366, mode)
      const resume = mode === 'resume' || mode === 'alternate'
      const index = resume ? 1 : mode === 'finale' ? 2 : 0
      assert.match(await page.$eval('.drawer-play', e => e.textContent), new RegExp(resume ? 'Continuar · T1 · E2' : mode === 'finale' ? 'Continuar · T2 · E1' : 'Empezar · T1 · E1'))
      await page.click('.drawer-play')
      if (mode === 'mismatch') {
        await page.waitForSelector('.download-files button')
        await page.click('.download-files button')
      }
      await playing(page, index)
      if (resume) await page.waitForFunction(() => document.querySelector('#player').currentTime === 115)
      await end(page)
      if (mode === 'mismatch' || mode === 'finale') assert.equal(await page.$('#vnext'), null)
      if (mode === 'missing') {
        await page.waitForSelector('#vnext')
        await page.click('#vnext')
        await page.waitForFunction(() => document.querySelector('#vstatus').textContent.includes('No hay una fuente adecuada'))
        assert.equal(await page.$eval('#vnext', e => e.disabled), false)
        await page.waitForFunction(() => document.activeElement.id === 'vnext')
        assert.equal(requests.filter(r => r.path === '/torrent/torrents').length, 1)
      }
      if (mode === 'cancel') {
        const held = new Promise(resolve => { state.held = resolve })
        await page.click('#vnext')
        await held
        await page.keyboard.press('Escape')
        await state.release()
        await page.waitForNetworkIdle({ idleTime: 100 })
        assert.equal(await page.$('#vdlg'), null)
        assert.equal(await page.$('#tdlg'), null)
      }
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS ' + mode)
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
