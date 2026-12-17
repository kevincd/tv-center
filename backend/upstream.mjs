// Only fixed-host public upstream requests use this process-local cache.
export function cachedFetch(fetcher = fetch) {
  var entries = new Map()
  return async function (url, options) {
    var key = String(url), now = Date.now(), entry = entries.get(key)
    if (entry && entry.expires > now) return (await entry.response).clone()
    entries.delete(key)
    if (entries.size >= 32) entries.delete(entries.keys().next().value)
    entry = { expires: now + options.cf.cacheTtl * 1000 }
    entry.response = fetcher(url, options).then(async function (response) {
      // Cache consumed responses so callers and concurrent readers get independent bodies.
      var reader = response.body?.getReader(), chunks = [], size = 0
      if (reader) while (true) {
        var chunk = await reader.read()
        if (chunk.done) break
        size += chunk.value.byteLength
        if (size > 2097152) { await reader.cancel(); throw new Error('Upstream response too large') }
        chunks.push(chunk.value)
      }
      var body = await new Blob(chunks).arrayBuffer()
      if (!response.ok) {
        if (entries.get(key) === entry) entries.delete(key)
      }
      return new Response(body, { status: response.status, headers: response.headers })
    }).catch(function (error) {
      if (entries.get(key) === entry) entries.delete(key)
      throw error
    })
    entries.set(key, entry)
    return (await entry.response).clone()
  }
}
