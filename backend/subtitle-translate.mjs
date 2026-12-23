import { providers } from './catalog-sync.mjs'

// Plan, measurements and the blind test behind the prompt and models: SUBTITLE-TRANSLATION-PLAN.md
var config = providers.cloudflare, prompt = `Eres un traductor profesional de subtítulos de {language} a castellano de España. Traduce el sentido, no las palabras:
adapta frases hechas, jerga e insultos a su equivalente natural en España, con el registro del personaje.
Mantén nombres propios. Cada línea de entrada es "N|texto"; " / " separa las dos líneas de un subtítulo.
Devuelve exactamente una línea "N|traducción" por cada línea de entrada, en el mismo orden, sin nada más.
Máximo 42 caracteres por línea de subtítulo; usa " / " para partir en dos líneas si hace falta.`
// The blind test covered English only; from Russian the model spreads a sentence over other cues, which breaks the timing.
var aligned = `
Muy importante: cada número tiene su propio tiempo en pantalla. Traduce en cada línea solo el texto de ese número, aunque la frase quede a medias
y continúe en el siguiente. Nunca pases palabras a otro número, ni unas dos números. No termines una línea con "/".`

function fail(message) { throw Object.assign(new Error(message), { shown: true }) }
function plain(value) { return value.replace(/<[^>]*>/g, '').replace(/-->/g, '').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ') }
function seconds(value) { return value.split(':').reduce(function (total, part) { return total * 60 + +part }, 0) }

// `vtt` is always subtitleVtt() output: a header, then "time\nbody" blocks.
function parse(vtt) {
  return vtt.trim().split('\n\n').slice(1).map(function (block) {
    var end = block.indexOf('\n'), body = block.slice(end + 1)
    return { time: block.slice(0, end), body: body, source: plain(body).split('\n').map(function (line) { return line.trim() }).filter(Boolean).join(' / ') }
  })
}

// Cue number -> translated lines, without the empty ones.
function translations(reply) {
  var found = new Map()
  for (var line of String(reply).replace(/<think>[\s\S]*?<\/think>/g, '').split('\n')) {
    var match = line.match(/^\s*(\d+)\s*\|\s*(.*)$/)
    var lines = match && plain(match[2]).split(/ \/(?: |$)/).map(function (part) { return part.trim() }).filter(Boolean)
    if (lines && lines.length) found.set(+match[1], lines)
  }
  return found
}

// options: { account, token, fetcher, read(id), write(id, vtt), used(), spend(neurons) }
export function translator(options) {
  var jobs = new Map(), running = 0, fetcher = options.fetcher || fetch

  async function ask(model, messages) {
    var spent = config.unknownNeurons // a timed-out call may still have been billed
    try {
      var response = await fetcher(config.url.replace('{account}', options.account), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(180000),
        headers: { Authorization: 'Bearer ' + options.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...model, messages: messages, max_tokens: 8000 })
      })
      if (!response.ok) { spent = 0; return { status: response.status } }
      var data = await response.json()
      if (data.usage?.neurons >= 0) spent = Math.ceil(data.usage.neurons)
      return { status: 200, reply: data.choices?.[0]?.message?.content }
    } catch (_) {
      return { status: 0 }
    } finally {
      if (spent) await options.spend(spent)
    }
  }

  async function translate(job, chunk) {
    var cues = job.cues.slice(chunk.start, chunk.start + config.chunk).filter(function (cue) { return cue.source })
    if (!cues.length) return
    var [first, second] = config.models, done = new Map(), todo = cues, status, retired = false
    function missing(cue) { return cue && !done.has(cue.number) }
    function overlong(cue) { return done.get(cue.number).some(function (line) { return line.length > 42 }) }
    for (var model of [first, first, second]) {
      if (retired && model === first) continue
      if (await options.used() >= config.dailyNeurons) {
        if (!cues.some(missing)) break
        fail('Límite diario de traducción alcanzado. El resto se muestra en el idioma original.')
      }
      var from = todo[0].number - 1
      var before = job.cues.slice(Math.max(0, from - config.context), from).map(function (cue) { return cue.source }).filter(Boolean)
      var result = await ask(model, [{ role: 'system', content: prompt.replace('{language}', job.language) + (job.language === 'inglés' ? '' : aligned) }, { role: 'user', content: 'Obra: ' + job.synopsis +
        '\nContexto previo (no traducir):\n' + (before.join('\n') || '(inicio)') +
        '\nTraduce:\n' + todo.map(function (cue) { return cue.number + '|' + cue.source }).join('\n') }])
      status = result.status
      if ([401, 403].includes(status)) fail('Revisa las claves de Cloudflare en el servidor.')
      if ([404, 410].includes(status)) retired = true
      if (status !== 200) continue
      var found = translations(result.reply)
      for (var cue of todo) if (found.has(cue.number)) done.set(cue.number, found.get(cue.number))
      // A missing cue was usually merged into its neighbour, so both are asked again.
      if (cues.some(missing)) todo = cues.filter(function (cue, index) { return missing(cue) || missing(cues[index - 1]) || missing(cues[index + 1]) })
      else {
        todo = cues.filter(overlong)
        if (todo.length <= 2 + cues.length / 10) break
      }
    }
    if (cues.some(missing)) fail(status === 429 ? 'Cloudflare ha alcanzado su límite. Inténtalo más tarde.' : 'No se pudo completar la traducción. Inténtalo de nuevo.')
    for (cue of cues) cue.text = done.get(cue.number).join('\n')
  }

  function render(job) {
    return 'WEBVTT\n\n' + job.cues.map(function (cue) { return cue.time + '\n' + (cue.text || cue.body) }).join('\n\n') + '\n'
  }

  async function run(id, job) {
    running++
    job.running = true
    try {
      while (job.pending.length) {
        // From the viewer's current position onwards, then whatever was left behind.
        var chunk = job.pending.find(function (entry) { return entry.end > job.at }) || job.pending[0]
        await translate(job, chunk)
        job.pending.splice(job.pending.indexOf(chunk), 1)
      }
      await options.write(id, render(job))
      jobs.delete(id)
    } catch (error) {
      if (!error.shown) console.error('Subtitle translation: ' + error.message)
      job.error = error.shown ? error.message : 'No se pudo completar la traducción. Inténtalo de nuevo.'
    } finally {
      job.running = false
      running--
    }
  }

  // Never waits for the model: answers with what is translated so far, the original for the rest.
  // load() -> { text: original VTT, synopsis, language: its Spanish name }
  // `queued`: no free slot yet; it starts on a later poll.
  return async function (id, at, load) {
    var job = jobs.get(id)
    if (!job) {
      var saved = await options.read(id)
      if (saved) return { text: saved, pending: 0, total: 0 }
      job = jobs.get(id)
    }
    if (!job) {
      // shortcut: unfinished chunks live in memory and are lost on restart; persist them if restarts waste quota
      for (var [key, old] of jobs) if (jobs.size >= 8 && old.cues && !old.running) jobs.delete(key)
      job = { at: at, error: '', running: false }
      jobs.set(id, job)
      job.ready = load().then(function (source) {
        job.synopsis = source.synopsis
        job.language = source.language
        job.cues = parse(source.text)
        job.cues.forEach(function (cue, index) { cue.number = index + 1 })
        // SubDL serves some files already mangled; translating them only burns the daily quota.
        if (job.cues.filter(function (cue) { return cue.source.includes('\ufffd') }).length > job.cues.length / 20) {
          throw Object.assign(new Error('Este subtítulo está dañado en SubDL. Prueba con otro.'), { status: 502 })
        }
        job.pending = []
        for (var start = 0; start < job.cues.length; start += config.chunk) {
          var last = job.cues[Math.min(start + config.chunk, job.cues.length) - 1]
          job.pending.push({ start: start, end: seconds(last.time.split(' --> ')[1]) })
        }
        job.total = job.pending.length
      }).catch(function (error) { jobs.delete(id); throw error })
    }
    await job.ready
    job.at = at
    if (job.pending.length && !job.running && !job.error) {
      if (running >= config.jobs) var queued = true
      else run(id, job)
    }
    var error = job.error
    if (!job.running) job.error = '' // reported once; the next request retries the missing chunks
    return { text: render(job), pending: job.pending.length, total: job.total, ...(queued ? { queued: true } : {}), ...(error ? { error: error } : {}) }
  }
}
