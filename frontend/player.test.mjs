import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { featuredPath, mediaPath, mediaUrl, nextEpisode, seriesContext, seriesEpisodes, seriesStart, vlcIntent } from './src/media.js'
import { remoteKey, validateInputs } from './src/remote.js'

function setup() {
  const elements = {}
  const cards = []
  function element(id, tagName = 'BUTTON', card = false) {
    const el = { id, tagName, classList: { contains: value => card && value === 'card' },
      focus() { document.activeElement = el }, click() { el.clicked = true }, closest: () => null,
      parentElement: { querySelector: () => null },
      querySelectorAll: () => [elements['#vurl'], elements['#vclose'], elements['#player']] }
    elements['#' + id] = el
    if (card) cards.push(el)
    return el
  }
  element('vurl', 'INPUT')
  element('vclose')
  element('player', 'VIDEO')
  element('q', 'INPUT')
  element('source', 'SELECT')
  element('grid', 'MAIN')
  elements['#grid'].querySelectorAll = () => cards
  for (let i = 0; i < 4; i++) element('card' + i, 'DIV', true)
  const document = { documentElement: { classList: { contains: () => false } }, activeElement: elements['#q'],
    querySelector: selector => selector === '.card' || selector === '#grid .card' ? cards[0] : elements[selector] || null,
    querySelectorAll: () => cards }
  globalThis.document = document
  globalThis.getComputedStyle = () => ({ gridTemplateColumns: '200px 200px' })
  return { elements, cards, element, document }
}

test.afterEach(() => { delete globalThis.document; delete globalThis.getComputedStyle })

test('series episodes exclude specials, invalid numbers and future releases without changing metadata', () => {
  const first = { season: 1, episode: 1 }, last = { season: 2, episode: 1 }
  const videos = [last, null, { season: 0, episode: 1 }, { season: 1, episode: 0 },
    { season: '1', episode: 2 }, { season: 1, episode: 1.5 },
    { season: 2, episode: 2, released: '2999-01-01' }, first]
  assert.deepEqual(seriesEpisodes(videos), [first, last])
  assert.equal(videos[0], last)
  assert.deepEqual(seriesEpisodes(null), [])
})

test('next episode follows catalog gaps and season boundaries, never invents an episode after the finale', () => {
  const videos = seriesEpisodes([{ season: 2, episode: 1 }, { season: 1, episode: 3 },
    { season: 1, episode: 1 }, { season: 1, episode: 1 }])
  assert.equal(nextEpisode(videos, { season: 1, episode: 1 }), videos[2])
  assert.equal(nextEpisode(videos, { season: 1, episode: 3 }), videos[3])
  assert.equal(nextEpisode(videos, { season: 2, episode: 1 }), null)
  assert.equal(nextEpisode(videos, { season: 9, episode: 1 }), null)
  assert.equal(nextEpisode([], null), null)
})

test('series start resumes the newest recognized episode or advances only when finished', () => {
  const videos = seriesEpisodes([{ season: 1, episode: 1 }, { season: 1, episode: 2 }, { season: 2, episode: 1 }])
  assert.equal(seriesStart(videos, []), videos[0])
  const progress = [{ path: 'Movie.mp4', finished: false }, { path: 'Show.S01E02.mp4', finished: false },
    { path: 'Show.S01E01.mp4', finished: true }]
  assert.equal(seriesStart(videos, progress), videos[1])
  progress[1].finished = true
  assert.equal(seriesStart(videos, progress), videos[2])
  assert.equal(seriesStart(videos, [{ path: 'Show.2x01.mp4', finished: true }]), null)
  assert.equal(seriesStart([], progress), null)
})

test('resume context requires matching IMDb metadata and a recognized episode, never reuses a release hash as title identity', () => {
  const item = { id: 'a'.repeat(40), imdb: 'tt1234567', title: 'Release S01E02', lang: 'Spanish' }
  const progress = { path: 'Show.1x02.mp4' }
  const meta = { id: item.imdb, type: 'series', name: 'Show', videos: [{ season: 1, episode: 2 }, { season: 2, episode: 1 }] }
  const context = seriesContext(item, progress, meta)
  assert.deepEqual(context.item, { id: item.imdb, title: 'Show', type: 'series' })
  assert.equal(context.episode, meta.videos[0])
  assert.equal(context.lang, 'Spanish')
  assert.equal(seriesContext(item, progress, null), null)
  assert.equal(seriesContext(item, progress, { ...meta, id: 'tt7654321' }), null)
  assert.equal(seriesContext(item, progress, { ...meta, type: 'movie' }), null)
  assert.equal(seriesContext(item, { path: 'unidentified.mp4' }, meta), null)
  assert.equal(seriesContext({ ...item, imdb: undefined }, progress, { ...meta, id: undefined }), null)
})

test('the production bundle parses and the entry loads relative, self-hosted assets', () => {
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
  const rootEntry = new URL('../index.html', import.meta.url)
  const published = readFileSync(rootEntry, 'utf8')
  assert.match(published, /src="\.\/frontend\/assets\/app\.js"/)
  assert.ok(readFileSync(new URL('./frontend/assets/app.js', rootEntry)).length)
  assert.ok(readFileSync(new URL('./frontend/assets/app.css', rootEntry)).length)
  assert.match(html, /src="\.\/assets\/app\.js"/)
  assert.match(html, /href="\.\/assets\/app\.css"/)
  assert.doesNotThrow(() => new vm.Script(readFileSync(new URL('./assets/app.js', import.meta.url), 'utf8')))
})

test('accepts local files and HTTPS stream URLs without changing query parameters', () => {
  assert.equal(mediaUrl('/media/movie%20name.mp4', 'http://pi.test:8080/'), 'http://pi.test:8080/media/movie%20name.mp4')
  assert.equal(mediaUrl('https://media.test/stream?index=2&play', 'https://site.test/tv-center/'), 'https://media.test/stream?index=2&play')
})

test('rejects empty values, magnets, scripts, data URLs and malformed URLs', () => {
  for (const value of ['', '  ', 'magnet:?xt=urn:btih:abc', 'javascript:alert(1)', 'data:video/mp4,abc', 'http://[']) {
    assert.throws(() => mediaUrl(value, 'http://pi.test:8080/'))
  }
})

test('an HTTPS page rejects HTTP media and resolves relative HTTPS media', () => {
  assert.throws(() => mediaUrl('http://192.168.1.50:8080/media/movie.mp4', 'https://site.test/tv-center/'), /HTTPS/)
  assert.equal(mediaUrl('./movie.mp4', 'https://site.test/tv-center/'), 'https://site.test/tv-center/movie.mp4')
})

test('vlcIntent keeps the stream query and scheme for Android VLC', () => {
  assert.equal(vlcIntent('https://pi.test/torrent/stream?link=ab&index=2&play'),
    'intent://pi.test/torrent/stream?link=ab&index=2&play#Intent;scheme=https;package=org.videolan.vlc;type=video/*;end')
  assert.equal(vlcIntent('http://192.168.1.140:8080/torrent/stream?link=ab&index=1&play'),
    'intent://192.168.1.140:8080/torrent/stream?link=ab&index=1&play#Intent;scheme=http;package=org.videolan.vlc;type=video/*;end')
})

test('Tizen Back closes the topmost dialog', () => {
  const { element } = setup()
  element('vdlg')
  element('tdlg')
  let closed
  let prevented = false
  remoteKey({ keyCode: 10009, preventDefault() { prevented = true } }, id => { closed = id })
  assert.equal(closed, 'vdlg')
  assert.ok(prevented)
})

test('video arrows stay native while Tab wraps focus within the dialog', () => {
  const { elements, element, document } = setup()
  element('vdlg')
  elements['#player'].focus()
  remoteKey({ key: 'ArrowRight', preventDefault() { assert.fail('native media arrow was intercepted') } })
  let prevented = false
  remoteKey({ key: 'Tab', preventDefault() { prevented = true } })
  assert.ok(prevented)
  assert.equal(document.activeElement, elements['#vurl'])
})

test('search ArrowDown enters cards, Enter opens a card and grid arrows preserve columns', () => {
  const { elements, cards, document } = setup()
  const event = key => ({ key, preventDefault() {} })
  remoteKey(event('ArrowDown'))
  assert.equal(document.activeElement, cards[0])
  remoteKey(event('Enter'))
  assert.ok(cards[0].clicked)
  remoteKey(event('ArrowDown'))
  assert.equal(document.activeElement, cards[2])
  remoteKey(event('ArrowUp'))
  remoteKey(event('ArrowUp'))
  assert.equal(document.activeElement, elements['#q'])
})

test('Continuar viendo cards navigate with their own columns and connect to search and the grid', () => {
  const { elements, cards, element, document } = setup()
  const section = element('continue', 'DIV')
  const resume = [element('resume0', 'BUTTON', true), element('resume1', 'BUTTON', true)]
  cards.splice(cards.indexOf(resume[0]), 2)
  section.querySelectorAll = () => resume
  section.querySelector = () => resume[0]
  elements['#grid'].querySelector = () => cards[0]
  for (const card of resume) card.closest = selector => selector === '#continue, #featured' ? section : null
  globalThis.getComputedStyle = el => ({ gridTemplateColumns: el === section ? '300px 300px 300px' : '200px 200px' })
  const query = document.querySelector
  document.querySelector = selector => selector === '#continue .card' ? resume[0] : query(selector)
  const event = key => ({ key, preventDefault() {} })
  resume[0].focus()
  remoteKey(event('ArrowRight'))
  assert.equal(document.activeElement, resume[1])
  remoteKey(event('ArrowDown'))
  assert.equal(document.activeElement, cards[0])
  remoteKey(event('ArrowUp'))
  assert.equal(document.activeElement, resume[0])
  remoteKey(event('ArrowUp'))
  assert.equal(document.activeElement, elements['#q'])
})

test('Destacados is one row between Continuar viendo and the grid; Cargar más follows the last row', () => {
  const { elements, cards, element, document } = setup()
  const row = element('featured', 'DIV')
  const top = [element('top0', 'BUTTON', true), element('top1', 'BUTTON', true), element('top2', 'BUTTON', true)]
  cards.splice(cards.indexOf(top[0]), 3)
  row.querySelectorAll = () => top
  row.querySelector = () => top[0]
  elements['#grid'].querySelector = () => cards[0]
  for (const card of top) card.closest = selector => selector === '#continue, #featured' ? row : null
  const more = element('more', 'BUTTON')
  elements['#grid .title-card:last-of-type .card'] = cards[3]
  const event = key => ({ key, preventDefault() {} })
  top[0].focus()
  remoteKey(event('ArrowRight'))
  remoteKey(event('ArrowRight'))
  assert.equal(document.activeElement, top[2]) // the whole row, not grid columns
  remoteKey(event('ArrowRight'))
  assert.equal(document.activeElement, top[2]) // edge: no wrap
  remoteKey(event('ArrowDown'))
  assert.equal(document.activeElement, cards[0])
  remoteKey(event('ArrowUp'))
  assert.equal(document.activeElement, top[0])
  remoteKey(event('ArrowUp'))
  assert.equal(document.activeElement, elements['#q'])
  cards[3].focus()
  remoteKey(event('ArrowDown'))
  assert.equal(document.activeElement, more)
  remoteKey(event('ArrowUp'))
  assert.equal(document.activeElement, cards[3])
})

test('native header select keys are not intercepted', () => {
  const { elements } = setup()
  elements['#source'].focus()
  remoteKey({ key: 'ArrowDown', preventDefault() { assert.fail('header control was intercepted') } })
})

test('key-code-only remotes recover focus and open cards', () => {
  const { element, cards, document } = setup()
  document.activeElement = element('body', 'BODY')
  remoteKey({ keyCode: 40, preventDefault() {} })
  assert.equal(document.activeElement.id, 'q')
  remoteKey({ keyCode: 40, preventDefault() {} })
  remoteKey({ keyCode: 13, preventDefault() {} })
  assert.ok(cards[0].clicked)
})

test('header and download controls are reachable without Tab; text editing stays native', () => {
  const { elements, element, document } = setup()
  const play = element('vopen'), server = element('tserver', 'INPUT'), connect = element('connect')
  const hidden = element('filters-button')
  hidden.offsetWidth = 0
  const controls = [play, hidden, elements['#q'], elements['#source'], server, connect]
  document.querySelectorAll = () => controls
  play.focus()
  remoteKey({ key: 'ArrowRight', preventDefault() {} })
  assert.equal(document.activeElement, elements['#q'])
  remoteKey({ key: 'ArrowUp', preventDefault() {} })
  assert.equal(document.activeElement, play)
  remoteKey({ key: 'ArrowLeft', preventDefault() {} })
  assert.equal(document.activeElement, connect)
  server.focus()
  remoteKey({ key: 'ArrowLeft', preventDefault() { assert.fail('text editing intercepted') } })
  remoteKey({ key: 'ArrowDown', preventDefault() {} })
  assert.equal(document.activeElement, connect)
})

test('video Up/Down reaches controls and media key activates the pause button', () => {
  const { elements, element, document } = setup()
  element('vdlg')
  const toggle = element('vpause')
  elements['#player'].focus()
  remoteKey({ key: 'ArrowUp', preventDefault() {} })
  assert.equal(document.activeElement, elements['#vclose'])
  remoteKey({ keyCode: 10252, preventDefault() {} })
  assert.ok(toggle.clicked)
})

test('dialog subtitle selects use native Up/Down and keep Left/Right and Tab navigation', () => {
  const { elements, element, document } = setup()
  const dialog = element('vdlg')
  const subtitles = element('subtitles', 'SELECT')
  dialog.querySelectorAll = selector => {
    assert.ok(selector.includes('select:not(:disabled)'))
    return [elements['#vurl'], subtitles, elements['#vclose']]
  }
  subtitles.focus()
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter']) {
    remoteKey({ key, preventDefault() { assert.fail('native subtitle selector was intercepted') } })
  }
  remoteKey({ key: 'Tab', preventDefault() {} })
  assert.equal(document.activeElement, elements['#vclose'])
  remoteKey({ key: 'Tab', shiftKey: true, preventDefault() {} })
  assert.equal(document.activeElement, subtitles)
  remoteKey({ key: 'ArrowRight', preventDefault() {} })
  assert.equal(document.activeElement, elements['#vclose'])
  remoteKey({ key: 'ArrowLeft', preventDefault() {} })
  assert.equal(document.activeElement, subtitles)
  remoteKey({ key: 'ArrowLeft', preventDefault() {} })
  assert.equal(document.activeElement, elements['#vurl'])
})


test('remote enters card options, activates them natively and returns to the grid', () => {
  const { cards, element, document } = setup()
  const options = element('options')
  options.classList.contains = value => value === 'card-options'
  options.closest = () => ({ querySelector: () => cards[0] })
  cards[0].parentElement.querySelector = () => options
  const event = key => ({ key, preventDefault() {} })
  cards[0].focus()
  remoteKey(event('ArrowRight'))
  assert.equal(document.activeElement, options)
  remoteKey({ key: 'Enter', preventDefault() { assert.fail('native button activation was intercepted') } })
  assert.equal(cards[0].clicked, undefined)
  remoteKey(event('ArrowLeft'))
  assert.equal(document.activeElement, cards[0])
  options.focus()
  remoteKey(event('ArrowDown'))
  assert.equal(document.activeElement, cards[2])
})

test('media releases dialog traps remote focus and closes with Escape or Tizen Back', () => {
  for (const event of [{ key: 'Escape' }, { keyCode: 10009 }]) {
    const { element, document } = setup()
    const dialog = element('mdlg')
    const close = element('mclose'), release = element('release')
    dialog.querySelectorAll = () => [release, close]
    close.focus()
    remoteKey({ key: 'ArrowDown', preventDefault() {} })
    assert.equal(document.activeElement, release)
    let closed
    remoteKey({ ...event, preventDefault() {} }, id => { closed = id })
    assert.equal(closed, 'mdlg')
  }
})

test('only Ctrl/Cmd K focuses search and Back closes the header panel before returning to search', () => {
  const { element, elements, document } = setup()
  const profile = element('profile')
  for (const modifier of ['ctrlKey', 'metaKey']) {
    profile.focus()
    let prevented = false
    remoteKey({ key: 'K', [modifier]: true, preventDefault() { prevented = true } })
    assert.ok(prevented)
    assert.equal(document.activeElement, elements['#q'])
  }
  profile.focus()
  const native = { key: 'k', ctrlKey: true, preventDefault() { assert.fail('unexpected shortcut') } }
  remoteKey({ ...native, shiftKey: true })
  remoteKey({ ...native, key: 'l' })
  element('hpanel')
  remoteKey(native)
  assert.equal(document.activeElement, profile)
  let closed
  remoteKey({ keyCode: 10009, preventDefault() {} }, id => { closed = id })
  assert.equal(closed, 'hpanel')
})

test('IMDb searches combine title and type without sending empty filters', () => {
  assert.equal(mediaPath('all', ''), '/api/media')
  assert.equal(mediaPath('movie', ''), '/api/media?type=movie')
  assert.equal(mediaPath('all', 'Matrix'), '/api/media?name=Matrix')
  assert.equal(mediaPath('series', 'A & B'), '/api/media?type=series&name=A+%26+B')
  assert.equal(mediaPath('movie', 'Matrix', 2), '/api/media?type=movie&name=Matrix&page=2')
  assert.equal(featuredPath('all'), '/api/media/featured')
  assert.equal(featuredPath('series'), '/api/media/featured?type=series')
})

test('handled editing events never close a dialog or move remote focus', () => {
  const { element, document } = setup()
  element('pdlg')
  const input = element('pname', 'INPUT')
  input.focus()
  remoteKey({ keyCode: 10009, defaultPrevented: true, preventDefault() { assert.fail('already handled') } }, () => assert.fail('editing closed the form'))
  assert.equal(document.activeElement, input)
})

test('read-only dialog fields allow horizontal remote navigation', () => {
  const { elements, element, document } = setup()
  element('vdlg')
  elements['#vurl'].readOnly = true
  elements['#vurl'].focus()
  remoteKey({ key: 'ArrowRight', preventDefault() {} })
  assert.equal(document.activeElement, elements['#vclose'])
})


test('locked required TV fields prevent submitting an empty form and enter editing', () => {
  var prevented = false, stopped = false, edited = false, focused = false, reported = false
  var empty = { value: '', click() { edited = true }, focus() { focused = true }, reportValidity() { reported = true } }
  validateInputs({ target: { querySelectorAll: () => [{ value: 'ready' }, empty] },
    preventDefault() { prevented = true }, stopPropagation() { stopped = true } })
  assert.ok(prevented && stopped && edited && focused && reported)
  validateInputs({ target: { querySelectorAll: () => [{ value: 'ready' }] },
    preventDefault() { assert.fail('valid form blocked') } })
})


test('root Back requests confirmation only after interactions are handled', () => {
  const { element } = setup()
  let requested = 0, closed
  const event = { keyCode: 10009, preventDefault() {} }
  remoteKey(event, id => { closed = id }, () => { requested++ })
  assert.equal(requested, 1)
  remoteKey({ ...event, defaultPrevented: true }, null, () => { requested++ })
  assert.equal(requested, 1)
  element('vdlg')
  remoteKey(event, id => { closed = id }, () => { requested++ })
  assert.equal(closed, 'vdlg')
  element('xdlg')
  remoteKey(event, id => { closed = id }, () => { requested++ })
  assert.equal(closed, 'xdlg')
  assert.equal(requested, 1)
})


test('an open TV selector takes Back before its parent dialog and root confirmation', () => {
  const { element } = setup()
  element('hpanel')
  element('selectdlg')
  let closed
  remoteKey({ keyCode: 10009, preventDefault() {} }, id => { closed = id }, () => assert.fail('selector exited app'))
  assert.equal(closed, 'selectdlg')
})


test('fullscreen Back restores the player before closing; subtitle selector takes priority', () => {
  const { element, document } = setup()
  element('vdlg')
  const fullscreen = element('vfullscreen')
  fullscreen.getAttribute = () => 'true'
  let closed
  remoteKey({ keyCode: 10009, preventDefault() {} }, id => { closed = id })
  assert.ok(fullscreen.clicked)
  assert.equal(document.activeElement, fullscreen)
  assert.equal(closed, undefined)
  element('selectdlg')
  fullscreen.clicked = false
  remoteKey({ keyCode: 10009, preventDefault() {} }, id => { closed = id })
  assert.equal(closed, 'selectdlg')
  assert.equal(fullscreen.clicked, false)
})

test('video without native controls uses OK for pause and arrows for app controls', () => {
  const { elements, element, document } = setup()
  element('vdlg')
  const pause = element('vpause')
  elements['#player'].controls = false
  elements['#player'].focus()
  remoteKey({ keyCode: 13, preventDefault() {} })
  assert.ok(pause.clicked)
  remoteKey({ keyCode: 39, preventDefault() {} })
  assert.equal(document.activeElement, elements['#vurl'])
})


function tvLayout () {
  const state = setup()
  state.document.documentElement.classList.contains = name => name === 'tv'
  function place (el, left, top, width = 100, height = 40) {
    el.offsetWidth = width
    el.offsetHeight = height
    el.getBoundingClientRect = () => ({ left, top, right: left + width, bottom: top + height })
    return el
  }
  const press = key => remoteKey({ key, preventDefault() {} })
  return { ...state, place, press }
}

test('TV arrows follow screen rows, cross filters and preserve the nearest card column', () => {
  const { elements, cards, element, document, place, press } = tvLayout()
  const home = place(element('home'), 0, 0)
  const search = place(elements['#q'], 120, 0)
  search.readOnly = true
  const settings = place(element('settings'), 240, 0)
  const genre = place(element('genre'), 0, 80)
  const language = place(element('language'), 240, 140)
  cards.forEach((card, i) => place(card, i % 2 * 120, 220 + Math.floor(i / 2) * 200, 100, 160))
  document.querySelectorAll = () => [home, search, settings, genre, language, ...cards]
  search.focus()
  press('ArrowUp')
  assert.equal(document.activeElement, search)
  press('ArrowRight')
  assert.equal(document.activeElement, settings)
  press('ArrowRight')
  assert.equal(document.activeElement, settings)
  press('ArrowDown')
  assert.equal(document.activeElement, genre)
  press('ArrowDown')
  assert.equal(document.activeElement, language)
  press('ArrowDown')
  assert.equal(document.activeElement, cards[1])
  press('ArrowDown')
  assert.equal(document.activeElement, cards[3])
  press('ArrowRight')
  assert.equal(document.activeElement, cards[3])
  press('ArrowUp')
  assert.equal(document.activeElement, cards[1])
  press('ArrowUp')
  assert.equal(document.activeElement, language)
  press('ArrowLeft')
  assert.equal(document.activeElement, language)
})

test('TV focus connects Continue Watching, filters and an incomplete last grid row', () => {
  const { cards, element, document, place, press } = tvLayout()
  const resume = place(element('resume'), 120, 80, 220, 60)
  const filter = place(element('filter'), 240, 160)
  cards.forEach((card, i) => place(card, i % 3 * 120, 240 + Math.floor(i / 3) * 200, 100, 160))
  document.querySelectorAll = () => [resume, filter, ...cards]
  cards[2].focus()
  press('ArrowDown')
  assert.equal(document.activeElement, cards[3])
  press('ArrowDown')
  assert.equal(document.activeElement, cards[3])
  filter.focus()
  press('ArrowUp')
  assert.equal(document.activeElement, resume)
  press('ArrowDown')
  assert.equal(document.activeElement, filter)
})

test('TV dialog arrows stay inside visible controls without wrapping; Tab still cycles', () => {
  const { element, document, place, press } = tvLayout()
  const dialog = element('pdlg')
  const input = place(element('pname', 'INPUT'), 0, 0, 220)
  input.readOnly = true
  const save = place(element('save'), 0, 80)
  const cancel = place(element('cancel'), 120, 80)
  const hidden = place(element('hidden'), 120, 0, 0, 0)
  dialog.querySelectorAll = () => [input, save, hidden, cancel]
  input.focus()
  press('ArrowDown')
  assert.equal(document.activeElement, save)
  press('ArrowRight')
  assert.equal(document.activeElement, cancel)
  press('ArrowDown')
  assert.equal(document.activeElement, cancel)
  press('ArrowUp')
  assert.equal(document.activeElement, input)
  press('ArrowLeft')
  assert.equal(document.activeElement, input)
  input.readOnly = false
  remoteKey({ key: 'ArrowRight', preventDefault() { assert.fail('editing intercepted') } })
  remoteKey({ key: 'Tab', shiftKey: true, preventDefault() {} })
  assert.equal(document.activeElement, cancel)
})


test('TV download navigation ignores disabled controls and loading placeholders, including key-code remotes', () => {
  const { element, document, place, press } = tvLayout()
  const server = place(element('tserver', 'INPUT'), 0, 0, 220)
  server.readOnly = true
  const connect = place(element('connect'), 240, 0)
  const skeleton = place(element('skeleton', 'SPAN'), 240, 80)
  skeleton.tabIndex = -1
  const disabled = place(element('disabled'), 240, 140)
  disabled.disabled = true
  const download = place(element('download', 'BUTTON', true), 0, 200, 200, 160)
  document.querySelectorAll = () => [server, connect, skeleton, disabled, download]
  server.focus()
  remoteKey({ keyCode: 39, preventDefault() {} })
  assert.equal(document.activeElement, connect)
  remoteKey({ keyCode: 40, preventDefault() {} })
  assert.equal(document.activeElement, download)
  press('ArrowUp')
  assert.equal(document.activeElement, server)
  remoteKey({ keyCode: 40, defaultPrevented: true, preventDefault() { assert.fail('handled input event intercepted') } })
  assert.equal(document.activeElement, server)
})
