import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

test('Tizen startup registers playback, preserves dialog Back and hides only at the root', () => {
  var listeners = {}, registered = [], hidden = 0, paused = 0, dialog = null
  var video = { pause() { paused++ } }
  var document = {
    hidden: true,
    documentElement: { classList: { add(value) { assert.equal(value, 'tv') } } },
    addEventListener(name, callback) { listeners[name] = callback },
    querySelector(selector) { return selector === '#player' ? video : dialog }
  }
  vm.runInNewContext(readFileSync(new URL('./start.js', import.meta.url), 'utf8'), {
    document,
    tizen: { tvinputdevice: { registerKey(key) { registered.push(key) } }, application: { getCurrentApplication() { return { hide() { hidden++ } } } } }
  })
  assert.deepEqual(registered, ['MediaPlayPause'])
  dialog = {}
  listeners.keydown({ keyCode: 10009, preventDefault() { assert.fail('dialog Back intercepted') } })
  assert.equal(hidden, 0)
  dialog = null
  var prevented = false
  listeners.keydown({ keyCode: 10009, preventDefault() { prevented = true } })
  assert.ok(prevented)
  assert.equal(hidden, 1)
  listeners.visibilitychange()
  assert.equal(paused, 1)
  document.hidden = false
  listeners.visibilitychange()
  assert.equal(paused, 1)
})

test('optional remote registration failure does not stop app startup', () => {
  var events = []
  assert.doesNotThrow(() => vm.runInNewContext(readFileSync(new URL('./start.js', import.meta.url), 'utf8'), {
    document: { documentElement: { classList: { add() {} } }, addEventListener(name) { events.push(name) } },
    tizen: { tvinputdevice: { registerKey() { throw new Error('unsupported') } } },
    console: { warn() {} }
  }))
  assert.deepEqual(events, ['keydown', 'visibilitychange'])
})
