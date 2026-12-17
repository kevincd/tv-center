// Run against the repository root served on localhost:8000, with optional external Playwright.
const { chromium } = require(process.argv[2] || 'playwright-core')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })
  try {
    for (const width of [390, 768, 1366, 1920]) {
      const page = await browser.newPage({ viewport: { width, height: 1080 }, ...(width === 1920 ? { userAgent: 'SMART-TV Tizen' } : {}) })
      page.setDefaultTimeout(8000)
      const torrentCalls = [], errors = []
      const hash = 'a'.repeat(40), other = 'b'.repeat(40)
      const release = (id, title, seeds) => ({ id, title, seeds, size: 1000000, description: seeds + ' seeds', magnet: 'magnet:?xt=urn:btih:' + id })
      await page.addInitScript(() => localStorage.setItem('tv-center-torrserver', 'http://127.0.0.1:8000/torrent'))
      page.on('pageerror', e => errors.push(e.message))
      await page.route('**/*', route => {
        const url = new URL(route.request().url()), path = url.pathname
        if (path.startsWith('/torrent')) { torrentCalls.push(route.request().url()); return route.fulfill({ json: path === '/torrent/stream' ? { hash, file_stats: [{ id: 1, path: 'Movie.Castellano.mp4', length: 1000 }] } : { hash, title: 'Movie' } }) }
        if (path === '/api/media') return route.fulfill({ json: { items: [{ id: 'tt1234567', title: 'Movie', type: 'movie', year: 2024 }] } })
        if (path.endsWith('/torrents')) return route.fulfill({ json: { items: [release(hash, 'Movie.2024.Castellano.1080p', 10), release(other, 'Movie.2024.MULTI.1080p', 900)] } })
        if (path === '/api/profiles') return route.fulfill({ json: { profiles: [] } })
        if (path.startsWith('/api/')) return route.fulfill({ json: { items: [], sources: [] } })
        if (url.host !== '127.0.0.1:8000') return route.fulfill({ json: {} })
        return route.continue()
      })
      await page.goto('http://127.0.0.1:8000/')
      if (width >= 768 && width !== 1920) assert.equal(await page.locator('#lang').inputValue(), 'Spanish')
      await page.locator('#grid .card').first().click()
      await page.getByText('Reproducir candidata', { exact: false }).waitFor()
      assert.equal(torrentCalls.length, 0)
      await page.locator('#mdlg .sources').first().waitFor()
      await page.locator('#mdlg summary').focus()
      await page.keyboard.press('Enter')
      assert.equal(await page.locator('#mdlg details').evaluate(el => el.open), true)
      await page.keyboard.press('ArrowDown')
      assert.equal(await page.locator('#mdlg details').evaluate(el => el.contains(document.activeElement)), true)
      assert.equal(torrentCalls.length, 0)
      await page.locator('.drawer-play').click()
      await page.locator('#tplay').click()
      await page.locator('#tconfirm').waitFor()
      await page.waitForFunction(() => document.activeElement.id === 'tconfirm')
      assert.equal(torrentCalls.length, 0)
      await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 10009, bubbles: true })))
      await page.locator('#tdlg').waitFor({ state: 'detached' })
      assert.equal(torrentCalls.length, 0)
      await page.locator('.drawer-play').click()
      await page.locator('#tdownload').click()
      assert.equal(torrentCalls.length, 0)
      await page.locator('#tinspect').click()
      await page.getByText('Movie.Castellano.mp4 · 1000 B').waitFor()
      assert.equal(torrentCalls.length, 1)
      assert(torrentCalls[0].includes('&stat'))
      assert(!torrentCalls[0].includes('&play'))
      await page.screenshot({ path: '/tmp/tv-content-' + width + '.png', fullPage: true })
      await page.locator('#tconfirm').focus()
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => document.querySelector('#downloads-config'))
      assert(torrentCalls.some(url => url.endsWith('/torrents')))
      assert(!torrentCalls.some(url => url.includes('&play')))
      assert.deepEqual(errors, [])
      console.log('PASS candidate warning, unknown disclosure and explicit download at ' + width)
      await page.close()
    }

    for (const [lang, marker] of [['English', 'English'], ['Russian', 'RUS']]) {
      const page = await browser.newPage({ viewport: { width: 1366, height: 1080 } })
      const titles = ['Movie.2024.' + marker + '.1080p', 'Movie.2024.Castellano.1080p', 'Movie.2024.MULTI.1080p']
      const calls = []
      await page.route('**/*', route => {
        const url = new URL(route.request().url()), path = url.pathname
        if (path.startsWith('/torrent')) { calls.push(path); return route.fulfill({ json: {} }) }
        if (path === '/api/media') return route.fulfill({ json: { items: [{ id: 'tt1234567', title: 'Movie', type: 'movie', year: 2024 }] } })
        if (path.endsWith('/torrents')) return route.fulfill({ json: { items: titles.map((title, i) => ({ id: String(i + 1).repeat(40), title, seeds: i ? 900 : 10, magnet: 'magnet:?xt=urn:btih:' + String(i + 1).repeat(40) })) } })
        if (path.startsWith('/api/')) return route.fulfill({ json: { profiles: [], sources: [] } })
        if (url.host !== '127.0.0.1:8000') return route.fulfill({ json: {} })
        return route.continue()
      })
      await page.goto('http://127.0.0.1:8000/?idioma=' + lang)
      await page.locator('#grid .card').first().click()
      await page.locator('#mdlg > div > .drawer-body > .sources .source-row:not(.skeleton)').waitFor()
      assert.equal(await page.locator('#mdlg > div > .drawer-body > .sources .source-row').count(), 1)
      assert.equal(await page.locator('#mdlg .source-play').first().getAttribute('title'), titles[0])
      await page.locator('#mdlg summary').click()
      assert.equal(await page.locator('#mdlg details .source-row').count(), 2)
      assert.equal(calls.length, 0)
      await page.close()
      console.log('PASS ' + lang + ' excludes foreign high-seed releases and separates unknowns')
    }
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await phone.route('**/*', route => new URL(route.request().url()).host === '127.0.0.1:8000' ? route.continue() : route.fulfill({ json: { items: [], profiles: [], sources: [] } }))
    await phone.goto('http://127.0.0.1:8000/')
    await phone.getByRole('button', { name: 'Filtros', exact: true }).click()
    assert.equal(await phone.locator('#fsheet select').first().inputValue(), 'Spanish')
    await phone.locator('#fsheet select').first().selectOption('all')
    await phone.locator('#fapply').click()
    assert(new URL(phone.url()).searchParams.get('idioma') === 'all')
    await phone.getByRole('button', { name: /^Filtros/ }).click()
    assert.equal(await phone.locator('#fsheet select').first().inputValue(), 'all')
    await phone.getByRole('button', { name: 'Limpiar', exact: true }).click()
    await phone.getByRole('button', { name: 'Filtros', exact: true }).click()
    assert.equal(await phone.locator('#fsheet select').first().inputValue(), 'Spanish')
    await phone.close()
    console.log('PASS mobile any-language apply/reopen and reset to Spanish')

    for (const type of ['movie', 'series']) {
      const page = await browser.newPage({ viewport: { width: 1366, height: 1080 } })
      const hash = 'd'.repeat(40), calls = []
      const title = type === 'series' ? 'Show.S02E05.Castellano.1080p' : 'Movie.2024.Castellano.1080p'
      const files = type === 'series' ? [{ id: 8, path: 'Show.S02E05.1080p.mkv', length: 10 }, { id: 4, path: 'Show.S02E06.mkv', length: 20 }] : [{ id: 3, path: 'Movie.mkv', length: 100 }, { id: 7, path: 'Extras.mkv', length: 300 }]
      await page.addInitScript(() => localStorage.setItem('tv-center-torrserver', 'http://127.0.0.1:8000/torrent'))
      await page.route('**/*', route => {
        const url = new URL(route.request().url()), path = url.pathname
        if (path === '/api/media') return route.fulfill({ json: { items: [{ id: 'tt1234567', title: 'Movie', type, year: 2024 }] } })
        if (path.endsWith('/torrents') && path.startsWith('/api/')) return route.fulfill({ json: { items: [{ id: hash, title, seeds: 20, magnet: 'magnet:?xt=urn:btih:' + hash }] } })
        if (path.startsWith('/torrent')) {
          calls.push(route.request().url())
          if (url.searchParams.has('play')) return route.fulfill({ body: '', contentType: 'video/mp4' })
          if (path.includes('/subs/')) return route.fulfill({ json: [] })
          if (path === '/torrent/torrents' && JSON.parse(route.request().postData()).action === 'list') return route.fulfill({ json: [] })
          return route.fulfill({ json: { hash, title, file_stats: files } })
        }
        if (path.includes('/meta/series/')) return route.fulfill({ json: { meta: { id: 'tt1234567', type: 'series', name: 'Movie', videos: [{ season: 2, episode: 5, name: 'Five' }] } } })
        if (path.startsWith('/api/')) return route.fulfill({ json: { profiles: [], sources: [] } })
        if (url.host !== '127.0.0.1:8000') return route.fulfill({ json: {} })
        return route.continue()
      })
      await page.goto('http://127.0.0.1:8000/')
      await page.locator('#grid .card').first().click()
      if (type === 'series') await page.getByRole('button', { name: /E5 Five/ }).click()
      await page.locator('.drawer-play').click()
      await page.locator('#tplay').click()
      await page.waitForFunction(() => document.activeElement.id === 'tconfirm')
      assert.equal(calls.length, 0)
      await page.keyboard.press('Enter')
      if (type === 'movie') {
        await page.locator('.download-files button').first().waitFor()
        assert.equal(await page.locator('.download-files button').count(), 2)
        assert.equal(await page.locator('#vdlg').count(), 0)
        assert(!calls.some(url => url.includes('&play')))
      } else {
        await page.locator('#vdlg').waitFor()
        await page.waitForFunction(() => document.querySelector('#player').src.includes('index=8'))
        assert(!calls.some(url => url.includes('index=4')))
      }
      await page.close()
      console.log('PASS ' + type + ' file selection preserves ambiguity or exact episode ID')
    }

    const inspectionPage = await browser.newPage({ viewport: { width: 1366, height: 1080 } })
    const unknownHash = 'e'.repeat(40), secondHash = 'f'.repeat(40)
    let inspectAttempts = 0, releaseDelayed
    const inspectionCalls = []
    await inspectionPage.addInitScript(() => localStorage.setItem('tv-center-torrserver', 'http://127.0.0.1:8000/torrent'))
    await inspectionPage.route('**/*', async route => {
      const url = new URL(route.request().url()), path = url.pathname
      if (path === '/api/media') return route.fulfill({ json: { items: [{ id: 'tt1234567', title: 'Movie', type: 'movie', year: 2024 }] } })
      if (path.startsWith('/api/') && path.endsWith('/torrents')) return route.fulfill({ json: { items: [unknownHash, secondHash].map((id, i) => ({ id, title: 'Movie.2024.MULTI.1080p.' + i, seeds: 20, magnet: 'magnet:?xt=urn:btih:' + id })) } })
      if (path.startsWith('/torrent')) {
        inspectionCalls.push(route.request().url())
        const inspectedHash = new URL(url.searchParams.get('link')).searchParams.get('xt').slice(9)
        if (inspectedHash === secondHash) {
          await new Promise(resolve => { releaseDelayed = resolve })
          return route.fulfill({ json: { hash: secondHash, file_stats: [{ id: 1, path: 'Stale.English.mkv', length: 10 }] } })
        }
        if (++inspectAttempts === 1) return route.fulfill({ status: 503 })
        return route.fulfill({ json: { hash: unknownHash, file_stats: [{ id: 1, path: 'Movie.2024.mkv', length: 10 }, { id: 2, path: 'Movie.2024.eng.srt', length: 2 }] } })
      }
      if (path.startsWith('/api/')) return route.fulfill({ json: { profiles: [], sources: [] } })
      if (url.host !== '127.0.0.1:8000') return route.fulfill({ json: {} })
      return route.continue()
    })
    await inspectionPage.goto('http://127.0.0.1:8000/?idioma=English')
    await inspectionPage.locator('#grid .card').first().click()
    await inspectionPage.locator('#mdlg summary').click()
    await inspectionPage.locator('#mdlg details .source-play').first().click()
    await inspectionPage.locator('#tinspect').click()
    await inspectionPage.getByText(/HTTP 503/).waitFor()
    await inspectionPage.locator('#tinspect').click()
    await inspectionPage.getByText('Movie.2024.eng.srt · 2 B').waitFor()
    await inspectionPage.locator('#tclose').click()
    await inspectionPage.waitForFunction(() => !document.querySelector('.drawer-play').disabled)
    assert.equal(await inspectionPage.locator('#mdlg > div > .drawer-body > .sources .source-row').count(), 1)
    assert.equal(await inspectionPage.locator('#mdlg details .source-row').count(), 1)
    assert.equal(inspectionCalls.length, 2)
    await inspectionPage.locator('#mdlg details .source-play').click()
    await inspectionPage.locator('#tinspect').click()
    await inspectionPage.waitForFunction(() => document.querySelector('#tinspect').disabled)
    await inspectionPage.locator('#tclose').click()
    await inspectionPage.locator('.drawer-play').click()
    await inspectionPage.locator('#tname').filter({ hasText: '.0' }).waitFor()
    releaseDelayed()
    // Let the deliberately late response settle before asserting dialog isolation.
    await inspectionPage.waitForTimeout(100)
    assert.equal(await inspectionPage.getByText(/Stale.English/).count(), 0)
    assert.equal(inspectionCalls.length, 3)
    assert(inspectionCalls.every(url => url.includes('&stat') && !url.includes('&play')))
    await inspectionPage.close()
    console.log('PASS metadata error/retry, subtitle promotion and stale-dialog isolation')

    const staticPage = await browser.newPage({ viewport: { width: 1366, height: 1080 } })
    const staticTorrentCalls = []
    await staticPage.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.host === 'localhost:8787' && url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, json: { error: 'Sin conexión' } })
      if (url.host === 'therarbg.to') return route.fulfill({ json: { results: [
        { infoHash: 'a'.repeat(40), name: 'Movie.2024.Castellano.1080p', seeders: 10, magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40) },
        { infoHash: 'b'.repeat(40), name: 'Movie.2024.English.1080p', seeders: 900, magnet: 'magnet:?xt=urn:btih:' + 'b'.repeat(40) }
      ] } })
      if (url.pathname.startsWith('/torrent')) { staticTorrentCalls.push(url.href); return route.fulfill({ json: {} }) }
      if (url.host !== '127.0.0.1:8000') return route.fulfill({ json: {} })
      return route.continue()
    })
    await staticPage.goto('http://127.0.0.1:8000/')
    await staticPage.locator('#grid button.card').first().waitFor({ timeout: 5000 })
    assert.equal(await staticPage.locator('#grid .card').count(), 1)
    await staticPage.locator('#grid .card').click()
    await staticPage.locator('#tname').filter({ hasText: 'Castellano' }).waitFor()
    await staticPage.locator('#tplay').click()
    await staticPage.locator('#tconfirm').waitFor()
    assert.equal(staticTorrentCalls.length, 0)
    await staticPage.close()
    console.log('PASS static fallback without Worker preserves language filtering and warning')
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
