var entries = {}

// shortcut: in-memory, per tab, 10 min; a reload clears it. A rejected load is forgotten so Reintentar refetches.
export function remember (key, load, now) {
  var time = now === undefined ? Date.now() : now, hit = entries[key]
  if (hit && time - hit.time < 600000) return hit.promise
  var promise = load()
  entries[key] = { time: time, promise: promise }
  promise.catch(function () { if (entries[key] && entries[key].promise === promise) delete entries[key] })
  return promise
}
