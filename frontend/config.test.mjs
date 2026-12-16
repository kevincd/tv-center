import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

var version = 0
function load (target, page, saved, blocked) {
  globalThis.window = {}
  globalThis.location = new URL(page)
  vm.runInNewContext(readFileSync(new URL('./config/' + target + '.js', import.meta.url), 'utf8'), { window, location })
  globalThis.localStorage = { getItem(key) {
    assert.equal(key, 'tv-center-torrserver')
    if (blocked) throw new Error('Storage unavailable')
    return saved
  } }
  return import('./src/config.js?test=' + version++)
}

test('each deployment resolves its own defaults and retains the local development API', async () => {
  var worker = 'https://tv-center-api.tv-center-api.workers.dev'
  for (var [target, page, expected, api] of [
    ['remote', 'https://kevincd.github.io/tv-center/', '', worker],
    ['rpi', 'http://192.168.1.140:8080/', 'http://192.168.1.140:8080/torrent', 'http://192.168.1.140:8080'],
    ['rpi', 'https://tv.example.org/', 'https://tv.example.org/torrent', 'https://tv.example.org'],
    ['tv', 'file:///opt/tv-center/index.html', 'http://192.168.1.140:8080/torrent', worker]
  ]) {
    var config = await load(target, page)
    assert.equal(config.apiBase, api)
    assert.equal(config.rememberedServer(), expected)
    config = await load(target, page, 'javascript:alert(1)')
    assert.equal(config.rememberedServer(), expected)
    config = await load(target, page, undefined, true)
    assert.equal(config.rememberedServer(), expected)
    config = await load(target, page, 'https://streams.example.com/torrent/')
    assert.equal(config.rememberedServer(), 'https://streams.example.com/torrent')
    config = await load(target, page, 'https://streams.example.com/torrent/')
    assert.equal(config.rememberedServer(), 'https://streams.example.com/torrent')
  }
  for (var host of ['localhost', '127.0.0.1']) {
    var config = await load('rpi', 'http://' + host + ':8000/')
    assert.equal(config.apiBase, 'http://localhost:8787')
  }
  var config = await load('remote', 'https://kevincd.github.io/tv-center/', 'http://192.168.1.140:8080/torrent')
  assert.equal(config.rememberedServer(), '')
})

test('web entries load configuration before the shared application', () => {
  for (var [path, config] of [['./index.html', './config/rpi.js'], ['../index.html', './frontend/config/remote.js']]) {
    var html = readFileSync(new URL(path, import.meta.url), 'utf8')
    assert.ok(html.indexOf(config) >= 0)
    assert.ok(html.indexOf(config) < html.indexOf('assets/app.js'))
  }
})
