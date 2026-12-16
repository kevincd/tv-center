import { torrServerUrl } from './torrserver.js'

var config = window.tvCenterConfig
export var apiBase = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:8787' : config.apiBase

export function rememberedServer () {
  try { return torrServerUrl(localStorage.getItem('tv-center-torrserver') || config.torrServerBase, location.href) } catch (_) {
    return config.torrServerBase ? torrServerUrl(config.torrServerBase, location.href) : ''
  }
}
