// Optional browser tooling: serve frontend/ on port 8000, then run with a puppeteer-core path.
// Every API, metadata and TorrServer request is intercepted; media events are simulated.
const { launch } = require(process.argv[2] || 'puppeteer-core')
const assert = require('node:assert/strict')
const preview = process.argv[3] || 'http://127.0.0.1:8000'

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
      const state = { release: null, held: null, metadata: [] }
      const home = mode.startsWith('home-'), delayed = mode === 'home-delayed' || mode === 'home-closed'
      const resumed = ['home-resume', 'home-unlisted', 'home-delayed', 'home-closed'].includes(mode)
      const index = resumed ? 0 : mode === 'home-final' ? 2 : 1
      const progress = home ? [{ id: sources[index].id, file: 7, path: 'Serie.' + sources[index].token + '.mp4', position: 120, duration: 600, finished: !resumed }] : []
      if (mode === 'home-remove') progress.push({ ...progress[0], file: 6, path: 'Serie.S01E01.mp4' })
      if (mode === 'home-superseded') progress.push({ id: sources[0].id, file: 7, path: 'Serie.S01E01.mp4', position: 120, duration: 600, finished: false })
      var saved = home ? [sources[index], ...(mode === 'home-superseded' ? [sources[0]] : [])].map(s => ({ ...s, imdb: mode === 'home-legacy' ? undefined : title.id, name: title.title, lang: 'Spanish' })) : []
      if (mode === 'home-unlisted') { saved = []; progress[0].imdb = title.id } // in no list: only the progress knows the title
      if (mode === 'home-overflow') {
        progress.splice(0, progress.length, ...Array.from({ length: 7 }, (_, i) => ({ id: (i + 4).toString(16).repeat(40), file: 7, path: 'Serie.S01E01.mp4', position: 600, duration: 600, finished: true })))
        saved = progress.map((p, i) => ({ ...sources[0], id: p.id, magnet: 'magnet:?xt=urn:btih:' + p.id, imdb: 'tt123450' + i, name: 'Serie ' + i }))
      }
      await page.setViewport({ width, height: width < 768 ? 844 : 1080 })
      if (width === 1920) await page.setUserAgent('SMART-TV Tizen')
      page.setDefaultTimeout(5000)
      page.on('pageerror', e => errors.push(e.message))
      await page.evaluateOnNewDocument(() => {
        localStorage.clear()
        window.mediaTest = { loads: [], hold: false, pending: [], reject: '' }
        const proto = HTMLMediaElement.prototype
        Object.defineProperties(proto, {
          duration: { get() { return 600 } },
          currentTime: { get() { return this._position || 0 }, set(v) { this._position = v } },
          paused: { get() { return this._paused !== false } },
          error: { get() { return this._error || null } },
          src: { get() { return this._src || '' }, set(v) {
            this._src = v; this._position = 0; this._error = null; window.mediaTest.loads.push(v)
            const ready = () => this.dispatchEvent(new Event('loadedmetadata'))
            if (window.mediaTest.hold) window.mediaTest.pending.push(ready)
            else queueMicrotask(ready)
          } }
        })
        const getAttribute = Element.prototype.getAttribute
        proto.getAttribute = function (name) { return name === 'src' ? this._src || null : getAttribute.call(this, name) }
        proto.removeAttribute = function (name) { if (name === 'src') this._src = ''; else Element.prototype.removeAttribute.call(this, name) }
        proto.canPlayType = type => type.includes('mpegurl') ? '' : 'probably'
        proto.play = function () {
          if (window.mediaTest.reject) return Promise.reject(Object.assign(new Error('Simulated playback failure'), { name: window.mediaTest.reject }))
          this._paused = false; this.dispatchEvent(new Event('play')); this.dispatchEvent(new Event('playing')); return Promise.resolve()
        }
        proto.pause = function () { this._paused = true; this.dispatchEvent(new Event('pause')) }
        proto.load = function () {}
      })
      if (mode === 'hls') await page.evaluateOnNewDocument(() => { HTMLMediaElement.prototype.canPlayType = () => 'probably' })
      await page.setRequestInterception(true)
      page.on('request', request => {
        const url = new URL(request.url()), path = url.pathname
        const json = data => request.respond({ contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(data) })
        if (request.method() === 'OPTIONS') return request.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'Content-Type' } })
        if (path === '/api/profiles') return json({ profiles: [{ id: 'test', name: 'Pruebas' }, { id: 'second', name: 'Segundo' }] })
        if (path.endsWith('/titles')) return json({ items: [] })
        if (path.endsWith('/lists')) return json({ lists: { favorites: path.includes('/second/') ? [] : saved, downloaded: [], wishlist: [] } })
        if (path.endsWith('/progress')) return json({ progress: path.includes('/second/') ? [] : home ? progress : mode === 'resume' || mode === 'alternate' || mode === 'finale' ? [{ id: sources[1].id, file: 7, path: 'Serie.S01E02.mp4', position: 120, duration: 600, finished: mode === 'finale' }] : [] })
        if (path.startsWith('/api/profiles/') && request.method() !== 'GET') { requests.push({ path, method: request.method(), data: request.postData() ? JSON.parse(request.postData()) : null }); return json({}) }
        if (path === '/api/media/' + title.id) return json({ item: title })
        if (path.endsWith('/torrents') && path.startsWith('/api/')) return json({ items: mode === 'missing' ? [sources[0]] : mode === 'home-missing' ? sources.slice(0, 2) : mode === 'alternate' ? sources.concat(alternate) : sources })
        if (path.startsWith('/api/media')) return json({ items: [title] })
        if (path.startsWith('/api/')) return json({ sources: [] })
        if (url.hostname === 'v3-cinemeta.strem.io') {
          if (path.includes('/search=')) return json({ metas: [] })
          requests.push({ path, method: 'GET' })
          const meta = mode === 'home-overflow' ? { ...title, id: path.match(/tt\d+/)[0], name: title.title, videos: [{ season: 1, episode: 1 }] } : { ...title, name: title.title, videos }
          const respond = () => json({ meta: path.includes('/series/') && mode !== 'home-no-meta' ? meta : null })
          if (delayed && path.includes('/series/')) { state.metadata.push(respond); return }
          return respond()
        }
        if (path === '/torrent/torrents') {
          const data = JSON.parse(request.postData()), source = sources.find(s => data.link.includes(s.id))
          requests.push({ path, data })
          const respond = () => json({ hash: source.id, title: source.title })
          if (mode === 'cancel' && source === sources[1]) { state.release = respond; state.held(); return }
          if ((mode === 'home-profile' || mode === 'home-superseded') && source === sources[2]) { state.release = respond; state.held(); return }
          return respond()
        }
        if (path === '/torrent/stream') {
          const source = sources.find(s => s.id === url.searchParams.get('link'))
          return json({ hash: source.id, file_stats: [{ id: 7, path: mode === 'mismatch' ? 'Other.S09E09.mp4' : 'Serie.' + source.token + '.mp4', length: 1024 }] })
        }
        if (path === '/torrent/gst/echo') return json({ gstreamer: { works: true } })
        if (path.startsWith('/torrent/subs/')) return json([])
        if (url.host === new URL(preview).host && (path === '/' || path.startsWith('/assets/') || path.startsWith('/config/'))) return request.continue()
        return request.abort()
      })
      await page.goto(preview + '/' + (home ? '' : '?titulo=' + title.id))
      if (home) {
        await page.waitForSelector('#grid .card')
        if (mode !== 'home-final' && mode !== 'home-overflow') await page.waitForSelector('#continue .card')
        if (!delayed) await page.waitForNetworkIdle({ idleTime: 100 })
        return { page, requests, errors, state }
      }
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
    async function closePlayer(page) {
      if (await page.$('.player-fullscreen')) await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('#vdlg'))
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
      assert(await page.$('.player-fullscreen'))
      assert.equal(await page.$('#vurl'), null)
      await page.keyboard.press('Escape')
      assert.equal(await page.$('.player-fullscreen'), null)
      assert(await page.$('#vdlg'))
      assert.equal(await page.$('#vurl'), null)
      await page.click('#vfullscreen')
      // Same-file recovery must retain progress identity and the next-episode context.
      await page.$eval('#player', v => { v.currentTime = 180; v.dispatchEvent(new Event('waiting')) })
      await page.waitForFunction(() => document.querySelector('#vstatus').textContent.includes('Esperando datos'))
      await new Promise(resolve => setTimeout(resolve, 4200))
      assert.equal(await page.$('.player-controls-hidden'), null)
      await page.$eval('#player', v => v.dispatchEvent(new Event('playing')))
      await page.waitForFunction(() => document.querySelector('#vstatus').textContent === '')
      for (const [code, message] of [[2, 'conexión'], [3, 'formato'], [4, 'formato'], [0, 'cargar']]) {
        if (width === 1920 && code === 2) await page.waitForSelector('.player-controls-hidden')
        await page.$eval('#player', (v, code) => { v._error = { code }; v.dispatchEvent(new Event('error')) }, code)
        await page.waitForFunction(() => document.activeElement.id === 'vretry')
        assert.match(await page.$eval('#vstatus', e => e.textContent), new RegExp(message))
        assert.equal(await page.$('.player-controls-hidden'), null)
        if (code === 2) await page.screenshot({ path: '/tmp/tv-playback-error-' + width + '.png' })
        const before = await page.evaluate(() => window.mediaTest.loads.length)
        await page.keyboard.press('Enter')
        await page.waitForFunction(() => !document.querySelector('#vretry'))
        assert.equal(await page.$eval('#player', v => v.currentTime), 180)
        assert.equal(await page.evaluate(() => window.mediaTest.loads.length), before + 1)
        assert.equal(await page.evaluate(() => new Set(window.mediaTest.loads).size), 1)
      }
      assert(requests.some(r => r.path.endsWith('/' + sources[0].id + '/7') && r.data.position === 180))
      await page.evaluate(() => { window.mediaTest.reject = 'NotAllowedError' })
      await page.$eval('#player', v => { v._error = { code: 2 }; v.dispatchEvent(new Event('error')) })
      await page.waitForSelector('#vretry')
      await page.click('#vretry')
      await page.waitForFunction(() => document.querySelector('#vstatus').textContent.includes('automática está bloqueada'))
      await page.evaluate(() => { window.mediaTest.reject = '' })
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => !document.querySelector('#vretry'))
      assert.equal(await page.$eval('#player', v => v.currentTime), 180)
      await page.$eval('#vpause', e => e.click())
      await page.evaluate(() => { window.mediaTest.reject = 'AbortError' }) // what pausing while loading rejects with
      await page.$eval('#vpause', e => e.click())
      await new Promise(resolve => setTimeout(resolve, 100))
      assert.equal(await page.$('#vretry'), null)
      await page.evaluate(() => { window.mediaTest.reject = '' })
      await page.$eval('#vpause', e => e.click())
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
      assert(requests.filter(r => r.path.includes('/progress/')).every(r => Object.keys(r.data).sort().join() === 'duration,imdb,path,position,settings' && r.data.imdb === title.id))
      await closePlayer(page)
      assert.deepEqual(errors, [])
      await page.screenshot({ path: '/tmp/tv-series-' + width + '.png' })
      await page.close()
      console.log('PASS start, season switch, next episode, season finale, end of series and Back: ' + width)
    }
    {
      const { page, requests, errors } = await open(1366, 'hls')
      await page.click('.drawer-play')
      await page.waitForFunction(() => document.querySelector('#player')?.src.includes('/gst/'))
      await page.$eval('#player', v => { v.currentTime = 210; v._error = { code: 3 }; v.dispatchEvent(new Event('error')) })
      await playing(page, 0)
      await page.waitForFunction(() => document.querySelector('#player').src.includes('/stream?'))
      assert.equal(await page.$eval('#player', v => v.currentTime), 210)
      assert.equal(await page.$('#vretry'), null)
      await page.$eval('#player', v => { v._error = { code: 2 }; v.dispatchEvent(new Event('error')) })
      await page.waitForSelector('#vretry')
      await page.click('#vretry')
      await page.waitForFunction(() => !document.querySelector('#vretry'))
      assert.equal(await page.$eval('#player', v => v.currentTime), 210)
      assert.equal(await page.evaluate(() => window.mediaTest.loads.filter(url => url.includes('/gst/')).length), 1)
      // A retry that fails before metadata must keep its pending resume position.
      await page.evaluate(() => { window.mediaTest.hold = true })
      for (let i = 0; i < 2; i++) {
        await page.$eval('#player', v => { v._error = { code: 2 }; v.dispatchEvent(new Event('error')) })
        await page.waitForSelector('#vretry')
        await page.click('#vretry')
        await page.waitForFunction(() => !document.querySelector('#vretry'))
      }
      assert.equal(await page.$eval('#player', v => v.currentTime), 0)
      await page.evaluate(() => { window.mediaTest.pending.splice(0).forEach(ready => ready()) })
      assert.equal(await page.$eval('#player', v => v.currentTime), 210)
      assert(!requests.some(r => r.path.includes('/progress/') && r.data.position === 0))
      await page.$eval('#player', v => { v._error = { code: 2 }; v.dispatchEvent(new Event('error')) })
      await page.waitForSelector('#vretry')
      await page.click('#vretry')
      await page.waitForFunction(() => !document.querySelector('#vretry'))
      await closePlayer(page)
      await page.evaluate(() => { window.mediaTest.pending.splice(0).forEach(ready => ready()) })
      assert.equal(await page.$('#vdlg'), null)
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS HLS fallback, same-file retry, pending resume and late metadata after close')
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
        await closePlayer(page)
        await state.release()
        await page.waitForNetworkIdle({ idleTime: 100 })
        assert.equal(await page.$('#vdlg'), null)
        assert.equal(await page.$('#tdlg'), null)
      }
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS ' + mode)
    }
    for (const mode of ['home-resume', 'home-unlisted', 'home-next', 'home-final', 'home-overflow', 'home-no-meta', 'home-legacy', 'home-delayed', 'home-closed', 'home-profile', 'home-superseded', 'home-remove', 'home-missing']) {
      const { page, requests, errors, state } = await open(1920, mode)
      if (mode === 'home-final' || mode === 'home-overflow') {
        await page.waitForFunction(() => !document.querySelector('#continue .card'))
        if (mode === 'home-overflow') assert.equal(new Set(requests.filter(r => r.path.startsWith('/meta/series/')).map(r => r.path)).size, 7)
      }
      else if (mode === 'home-remove') {
        await page.click('#continue .card-options')
        await page.$$eval('#hpanel button', es => es.find(e => e.textContent === 'Quitar de Continuar viendo').click())
        await page.waitForFunction(() => !document.querySelector('#continue .card'))
        assert.deepEqual(requests.filter(r => r.method === 'DELETE').map(r => r.path.split('/').pop()).sort(), ['6', '7'])
      } else {
        if (['home-next', 'home-profile', 'home-superseded', 'home-missing'].includes(mode)) assert.match(await page.$eval('#continue .card', e => e.textContent), /Siguiente: T2 · E1/)
        if (mode === 'home-no-meta' || mode === 'home-legacy') assert(!/Siguiente:/.test(await page.$eval('#continue .card', e => e.textContent)))
        const held = new Promise(resolve => { state.held = resolve })
        await page.click('#continue .card')
        if (mode === 'home-profile' || mode === 'home-superseded') {
          await held
          if (mode === 'home-profile') {
            await page.click('#profile')
            await page.$$eval('#hpanel button', es => es.find(e => e.textContent.includes('Segundo')).click())
          } else {
            await page.$$eval('#continue .card', es => es[1].click())
            await playing(page, 0)
          }
          await state.release()
          await page.waitForNetworkIdle({ idleTime: 100 })
          if (mode === 'home-profile') assert.equal(await page.$('#vdlg'), null)
          else await playing(page, 0)
          assert.equal(await page.$('#tdlg'), null)
        } else if (mode === 'home-no-meta') {
          await page.waitForSelector('#mdlg')
          assert.equal(requests.filter(r => r.path === '/torrent/torrents').length, 0)
        } else if (mode === 'home-legacy') {
          await page.waitForSelector('.download-files button')
          assert.equal(await page.$('#vdlg'), null)
        } else if (mode === 'home-missing') {
          await page.waitForFunction(() => document.querySelector('#account-status').textContent.includes('No hay una fuente adecuada'))
          assert.equal(requests.filter(r => r.path === '/torrent/torrents').length, 0)
        } else {
          await playing(page, mode === 'home-next' ? 2 : 0)
          if (mode !== 'home-next') await page.waitForFunction(() => document.querySelector('#player').currentTime === 115)
          if (mode === 'home-unlisted') {
            await page.click('#vtracks')
            await page.waitForSelector('#subtitle-search', { visible: true }) // SubDL needs the title's IMDb id
          }
          if (mode === 'home-closed') await closePlayer(page)
          if (mode === 'home-delayed' || mode === 'home-closed') {
            await Promise.all(state.metadata.map(respond => respond()))
            await page.waitForNetworkIdle({ idleTime: 100 })
          }
          if (mode === 'home-closed') assert.equal(await page.$('#vdlg'), null)
          else {
            await end(page)
            if (mode === 'home-next') assert.equal(await page.$('#vnext'), null)
            else await page.waitForSelector('#vnext')
            if (mode === 'home-unlisted') assert(requests.some(r => r.path.includes('/progress/') && r.data.imdb === title.id))
          }
        }
      }
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS ' + mode)
    }
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
