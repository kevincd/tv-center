import { build, context } from 'esbuild'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'

var options = {
  entryPoints: ['src/app.jsx'],
  bundle: true,
  external: ['./fonts/*'],
  minify: true,
  target: ['chrome55'],
  outfile: 'assets/app.js'
}

// GitHub Pages keeps its root entry; Docker and development serve frontend/ directly.
cpSync('src/styles/fonts', 'assets/fonts', { recursive: true })
var html = readFileSync('index.html', 'utf8')
writeFileSync('../index.html', html.replaceAll('./assets/', './frontend/assets/').replace('./config/rpi.js', './frontend/config/remote.js'))

if (process.argv.includes('--dev')) {
  var server = await context(options)
  await server.watch()
  await server.serve({ host: '127.0.0.1', port: 8000, servedir: '.' })
  console.log('TV Center: http://127.0.0.1:8000')
} else {
  await build(options)
}
