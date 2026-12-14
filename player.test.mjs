import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1]
const playerCode = script.slice(script.indexOf('function playUrl ('), script.indexOf('function api ('))
const remoteCode = script.slice(script.indexOf("document.addEventListener('keydown'"), script.indexOf('\nload()\n'))

function setup(protocol = 'http:') {
  const elements = {}
  let active
  function element(id, tagName = 'BUTTON') {
    const classes = new Set()
    const attributes = {}
    const el = {
      id, tagName, value: '', textContent: '', connected: true,
      classList: {
        add: value => classes.add(value),
        remove: value => classes.delete(value),
        contains: value => classes.has(value)
      },
      focus() { active = el },
      getAttribute: name => attributes[name] || null,
      removeAttribute: name => { delete attributes[name] },
      querySelectorAll: () => [elements['#vurl'], elements['#vclose'], elements['#player']]
    }
    Object.defineProperty(el, 'src', { get: () => attributes.src, set: value => { attributes.src = value } })
    elements['#' + id] = el
    return el
  }
  ;['vopen', 'vclose', 'vform', 'vstatus', 'vdlg', 'pdlg', 'tdlg'].forEach(id => element(id))
  element('vurl', 'INPUT')
  const video = element('player', 'VIDEO')
  video.play = () => Promise.resolve()
  video.pause = () => { video.paused = true }
  video.load = () => { video.unloaded = !video.src }
  active = elements['#vopen']
  let keydown
  const document = {
    get activeElement() { return active },
    documentElement: { contains: el => el.connected },
    addEventListener: (type, handler) => { if (type === 'keydown') keydown = handler }
  }
  const context = vm.createContext({
    URL, document, location: { protocol, href: protocol + '//pi.test:8080/' },
    $: selector => elements[selector], playerFocus: null, playbackReq: 0
  })
  vm.runInContext(playerCode + remoteCode, context)
  return { context, video, elements, keydown: event => keydown(event) }
}

test('the entire frontend script parses', () => {
  assert.doesNotThrow(() => new vm.Script(script))
})

test('accepts a local file URL and an HTTPS stream URL with query parameters', () => {
  const { context, video } = setup()
  context.openPlayer('/media/movie%20name.mp4')
  assert.equal(video.src, 'http://pi.test:8080/media/movie%20name.mp4')
  context.playUrl('https://media.test/stream?index=2&play')
  assert.equal(video.src, 'https://media.test/stream?index=2&play')
})

test('rejects empty values, magnets, script URLs and invalid URLs without replacing playback', () => {
  const { context, video, elements } = setup()
  context.openPlayer('/media/movie.mp4')
  const src = video.src
  for (const value of ['', '  ', 'magnet:?xt=urn:btih:abc', 'javascript:alert(1)', 'data:video/mp4,abc', 'http://[']) {
    context.playUrl(value)
    assert.equal(video.src, src)
    assert.ok(elements['#vstatus'].textContent)
  }
})

test('an HTTPS page rejects HTTP media but accepts HTTPS media', () => {
  const { context, video, elements } = setup('https:')
  context.openPlayer('http://192.168.1.50:8080/media/movie.mp4')
  assert.equal(video.src, undefined)
  assert.match(elements['#vstatus'].textContent, /HTTPS/)
  context.playUrl('https://media.test/movie.mp4')
  assert.equal(video.src, 'https://media.test/movie.mp4')
})

test('Tizen Back closes and unloads playback, then restores focus', () => {
  const { context, video, elements, keydown } = setup()
  context.openPlayer('/media/movie.mp4')
  let prevented = false
  keydown({ keyCode: 10009, preventDefault() { prevented = true } })
  assert.ok(prevented)
  assert.equal(video.src, undefined)
  assert.ok(video.paused && video.unloaded)
  assert.equal(elements['#vdlg'].classList.contains('open'), false)
  assert.equal(context.document.activeElement, elements['#vopen'])
})

test('media arrows stay native and Tab can leave the video', () => {
  const { context, video, keydown } = setup()
  context.openPlayer('/media/movie.mp4')
  assert.equal(context.document.activeElement, video)
  keydown({ key: 'ArrowRight', preventDefault() { assert.fail('native media arrow was intercepted') } })
  let prevented = false
  keydown({ key: 'Tab', preventDefault() { prevented = true } })
  assert.ok(prevented)
  assert.notEqual(context.document.activeElement, video)
})

test('a late autoplay rejection cannot overwrite the next playback status', async () => {
  const { context, video, elements } = setup()
  let reject
  video.play = () => new Promise((resolve, fail) => { reject = fail })
  context.openPlayer('/media/first.mp4')
  context.closePlayer()
  video.play = () => Promise.resolve()
  context.openPlayer('/media/second.mp4')
  reject({ name: 'NotAllowedError' })
  await Promise.resolve()
  assert.equal(elements['#vstatus'].textContent, 'Cargando vídeo…')
})

test('autoplay rejection and media errors leave actionable status messages', async () => {
  const { context, video, elements } = setup()
  video.play = () => Promise.reject({ name: 'NotAllowedError' })
  context.openPlayer('/media/movie.mp4')
  await Promise.resolve()
  assert.match(elements['#vstatus'].textContent, /controles/)
  video.onerror()
  assert.match(elements['#vstatus'].textContent, /formatos/)
  video.onplaying()
  assert.equal(elements['#vstatus'].textContent, '')
})
