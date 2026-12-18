import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

var root = fileURLToPath(new URL('.', import.meta.url))
var dist = root + 'dist/'
rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })
var html = readFileSync(new URL('../frontend/index.html', import.meta.url), 'utf8')
writeFileSync(dist + 'index.html', html.replace('./config/rpi.js', './config.js').replace('<script defer src="./assets/app.js">', '<script defer src="./start.js"></script>\n<script defer src="./assets/app.js">'))
var config = readFileSync(new URL('../frontend/config/tv.js', import.meta.url), 'utf8')
// Public builds: TV_CENTER_URL=https://host (not committed); the user signs in on the TV (LoginDialog).
var publicUrl = (process.env.TV_CENTER_URL || '').replace(/\/+$/, '')
if (publicUrl) {
  if (!/^https:\/\/[^/?#@]+$/.test(publicUrl)) throw new Error('TV_CENTER_URL must be an https origin, e.g. https://example.duckdns.org')
  config += 'Object.assign(window.tvCenterConfig, ' + JSON.stringify({ apiBase: publicUrl, torrServerBase: publicUrl + '/torrent' }) + ')\n'
}
writeFileSync(dist + 'config.js', config)
cpSync(new URL('../frontend/assets', import.meta.url), dist + 'assets', { recursive: true })
var files = ['config.xml', 'start.js', 'icon.png']
files.forEach(function (name) { copyFileSync(root + name, dist + name) })
rmSync(root + 'TV-Center-unsigned.wgt', { force: true })
execFileSync('zip', ['-q', '-r', '../TV-Center-unsigned.wgt', 'config.xml', 'config.js', 'index.html', 'icon.png', 'start.js', 'assets'], { cwd: dist })
console.log('Unsigned package: tizen/TV-Center-unsigned.wgt. Sign tizen/dist with a Samsung certificate before installing (see tizen/README.md).')
