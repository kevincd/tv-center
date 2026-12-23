// Optional: node frontend/favorites-check.cjs /path/to/puppeteer-core
// Runs the production HTTP handler and migrations against a disposable SQLite DB.
const { launch } = require(process.argv[2] || 'puppeteer-core')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const assert = require('node:assert/strict')

;(async () => {
  const { startServer } = await import('../backend/server.mjs')
  const directory = mkdtempSync(join(tmpdir(), 'tv-title-ui-'))
  let app, browser, upstream = 0
  const web = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    if (path.startsWith('/api/')) return app.server.emit('request', req, res)
    const file = path === '/' ? 'index.html' : /\/(assets|config)\//.test(path) ? path.slice(1) : ''
    try {
      res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/html')
      res.end(readFileSync(join(__dirname, file)))
    } catch (_) { res.writeHead(404); res.end() }
  })
  try {
    // This loopback address uses the Pi's same-origin config without localhost's fixed API port.
    web.listen(0, '127.0.0.2')
    await once(web, 'listening')
    const origin = 'http://127.0.0.2:' + web.address().port
    app = startServer({ path: join(directory, 'fixture.sqlite'), host: '127.0.0.1', port: 0, origins: origin, omdbKey: '', readOnly: '0', fetcher() { upstream++; throw new Error('Unexpected upstream') } })
    await once(app.server, 'listening')
    const db = app.database.sqlite, movie = 'tt1234567', series = 'tt7654321'
    for (const [id, type] of [[movie, 'movie'], [series, 'series']]) db.prepare("INSERT INTO media (id, title, original_title, type, year, rating, votes, genres) VALUES (?, ?, ?, ?, 2020, 8, 100, '[18]')").run(id, type === 'movie' ? 'Película de prueba' : 'Serie de prueba', 'Original', type)
    async function api(path, method = 'GET', body) {
      const response = await fetch(origin + '/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      const data = await response.json()
      assert.equal(response.status, 200, JSON.stringify(data))
      return data
    }
    const release = id => ({ id, title: 'Release 1080p Castellano AAC', description: '1 GB · 100 seeds', magnet: 'magnet:?xt=urn:btih:' + id, seeds: 100, imdb: movie, name: 'Película de prueba' })
    const a = release('a'.repeat(40)), b = release('b'.repeat(40)), unknown = { ...release('c'.repeat(40)), imdb: null, name: 'Fuente sin identificar' }
    browser = await launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: true })
    for (const width of [390, 768, 1366, 1920]) {
      db.exec('DELETE FROM profiles')
      const one = (await api('/profiles', 'POST', { name: 'Uno' })).profile.id
      const two = (await api('/profiles', 'POST', { name: 'Dos' })).profile.id
      const page = await browser.newPage(), requests = [], errors = []
      const state = { failDetails: false, failSources: false, old: false, failUndo: false, hold: false, release: null, held: null }
      page.setDefaultTimeout(5000)
      await page.setViewport({ width, height: width < 768 ? 844 : 1080 })
      if (width === 1920) await page.setUserAgent('SMART-TV Tizen')
      await page.evaluateOnNewDocument(() => localStorage.clear())
      page.on('pageerror', e => errors.push(e.message))
      await page.setRequestInterception(true)
      page.on('request', request => {
        const url = new URL(request.url()), path = url.pathname, method = request.method()
        const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(data) })
        if (url.origin === origin) {
          if (path.startsWith('/api/')) requests.push({ path, method, body: request.postData() })
          if (path.endsWith('/torrents')) return state.failSources ? json({ error: 'Fuente no disponible' }, 503) : json({ items: [] })
          if (path === '/torrent/gst/echo') return json({ gstreamer: { works: false } })
          if (path.startsWith('/torrent/')) { errors.push('Unexpected torrent request: ' + path); return request.abort() }
          if (state.old && path.includes('/titles')) return json({ error: 'Ruta no encontrada' }, 404)
          if (state.failDetails && path === '/api/media/' + movie) return json({ error: 'Sin conexión' }, 503)
          if (state.failUndo && method === 'PUT' && path.endsWith('/favorites/' + b.id)) { state.failUndo = false; return json({ error: 'Fallo simulado' }, 503) }
          if (state.hold && method === 'PUT' && path.endsWith('/titles/' + movie)) { state.release = () => request.continue(); state.held(); return }
          return request.continue()
        }
        if (url.hostname === 'v3-cinemeta.strem.io') return json({ meta: null })
        return request.abort()
      })
      async function open(id) {
        await page.goto(origin + '/?titulo=' + id)
        await ready()
      }
      async function ready() {
        await page.waitForSelector('#mfavorite')
        await page.waitForFunction(() => { const button = document.querySelector('#mfavorite'); return button && !button.disabled })
        await page.$eval('.drawer', e => Promise.all(e.getAnimations().map(a => a.finished)))
      }
      async function list() {
        if (await page.$('#mdlg')) {
          await page.$eval('.drawer', e => Promise.all(e.getAnimations().map(a => a.finished)))
          await page.click('#mclose')
        }
        await page.waitForFunction(() => !document.querySelector('#mdlg'))
        await page.waitForFunction(() => !new URL(location.href).searchParams.has('titulo'))
        if (width < 768) await page.click('#bottom-nav button:nth-child(2)')
        else await page.click('header nav button:nth-child(4)')
        await page.waitForSelector('#grid .card')
      }
      async function pressed(value) { await page.waitForFunction(value => document.querySelector('#mfavorite')?.getAttribute('aria-pressed') === String(value), {}, value) }
      await open(movie)
      assert.equal(await page.$eval('.drawer-play', e => e.disabled), true)
      await page.click('#mfavorite')
      await pressed(true)
      assert.equal((await api('/profiles/' + one + '/titles')).items[0].id, movie)
      assert.equal(db.prepare('SELECT count(*) AS n FROM list_items').get().n, 0)
      await page.click('#toast button')
      await pressed(false)
      assert.equal((await api('/profiles/' + one + '/titles')).items.length, 0)
      await ready()
      await page.click('#mfavorite')
      await pressed(true)
      await list()
      await page.reload()
      await list()
      state.failDetails = true
      await page.click('#grid .card')
      await ready()
      assert.equal(await page.$eval('.drawer h2', e => e.textContent), 'Película de prueba')
      await pressed(true)
      state.failDetails = false
      await open(series)
      assert.equal(await page.$('#mseason'), null)
      await page.click('#mfavorite')
      await pressed(true)
      for (const entry of [a, b, unknown]) await api('/profiles/' + one + '/lists/favorites/' + entry.id, 'PUT', entry)
      await api('/profiles/' + one + '/lists/wishlist/' + a.id, 'PUT', a)
      await api('/profiles/' + two + '/lists/favorites/' + a.id, 'PUT', a)
      await page.reload()
      await ready()
      await list()
      assert.equal(await page.$$eval('#grid .card', es => es.length), 3)
      await page.click('#grid .card[aria-label*="Película de prueba"]')
      await ready()
      await page.waitForFunction(() => document.querySelectorAll('#mdlg .source-row').length === 2)
      await page.click('#mfavorite')
      await pressed(false)
      assert.deepEqual((await api('/profiles/' + one + '/lists')).lists.favorites.map(i => i.id), [unknown.id])
      assert.equal((await api('/profiles/' + two + '/lists')).lists.favorites.length, 1)
      assert.equal((await api('/profiles/' + one + '/lists')).lists.wishlist.length, 1)
      state.failUndo = true
      await page.click('#toast button')
      await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Fallo simulado'))
      await page.click('#toast button')
      await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Restaurado'))
      const restored = (await api('/profiles/' + one + '/lists')).lists.favorites
      assert.equal(restored.length, 3)
      assert.equal(restored.find(i => i.id === a.id).magnet, a.magnet)
      assert.equal(restored.find(i => i.id === b.id).magnet, b.magnet)
      state.failSources = true
      await open(movie)
      await page.waitForSelector('.sources-state [role=alert]')
      assert.equal(await page.$eval('.drawer-play', e => e.disabled), false)
      state.failSources = false
      await page.screenshot({ path: '/tmp/tv-title-favorites-' + width + '.png' })
      // Old APIs keep legacy lists; retry can discover support without reloading the page.
      state.old = true
      await page.reload()
      await page.waitForFunction(() => document.querySelector('.drawer-status')?.textContent.includes('no está disponible'))
      assert.equal(await page.$eval('#mfavorite', e => e.disabled), true)
      await list()
      assert.equal(await page.$$eval('#grid .card', es => es.length), 3)
      await page.click('#grid .card')
      await page.waitForSelector('#tdlg')
      await page.keyboard.press('Escape')
      state.old = false
      await open(movie)
      // An in-flight save must not update a newly selected profile.
      await page.click('#mfavorite')
      await pressed(false)
      state.hold = true
      const held = new Promise(resolve => { state.held = resolve })
      await page.click('#mfavorite')
      await held
      await page.click('#mclose')
      await page.click('#profile')
      const options = await page.$$('#hpanel button')
      for (const option of options) if ((await option.evaluate(e => e.textContent)).includes('Dos')) { await option.click(); break }
      await page.waitForFunction(() => document.querySelector('#profile').textContent.includes('Dos'))
      await state.release()
      await page.waitForNetworkIdle({ idleTime: 150 })
      await page.click('#grid .card[aria-label*="Película de prueba"]')
      await ready()
      assert.match(await page.$eval('#profile', e => e.textContent), /Dos/)
      await pressed(true) // profile two still owns its original legacy favorite
      assert.deepEqual((await api('/profiles/' + two + '/titles')).items, [])
      await page.click('#mfavorite')
      await pressed(false)
      await page.click('#toast button')
      await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Restaurado'))
      assert.deepEqual((await api('/profiles/' + two + '/titles')).items, [])
      assert.equal((await api('/profiles/' + two + '/lists')).lists.favorites[0].magnet, a.magnet)
      assert.equal(requests.filter(r => r.method === 'PUT' && r.path.includes('/titles/')).every(r => !r.body), true)
      assert.deepEqual(errors, [])
      await page.close()
      console.log('PASS real API: save/reopen, source-less series, snapshots, deduplication, remove/undo/retry, old API and profile race: ' + width)
    }
    assert.equal(upstream, 0)
  } finally {
    if (browser) await browser.close()
    await new Promise(resolve => web.close(resolve))
    if (app) await app.close()
    rmSync(directory, { recursive: true, force: true })
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
