import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { fmtSize, posterFor, searchTorrents, titleOf } from './catalog.js'
import { mediaUrl, webtorUrl } from './media.js'
import { remoteKey } from './remote.js'
import { torrRequest, torrServerUrl, torrentStream, videoFiles } from './torrserver.js'
import './styles.css'

// Set the deployed workers.dev URL here. Local previews use Wrangler automatically.
var API_BASE = 'https://tv-center-api.tv-center-api.workers.dev'
var apiBase = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:8787' : API_BASE
var enc = encodeURIComponent
if (/Tizen|SMART-TV|Web0S/.test(navigator.userAgent)) document.documentElement.classList.add('tv')
var listNames = { favorites: 'Favoritos', downloaded: 'Descargados', wishlist: 'Lista de deseos' }

function api (path, method, body) {
  return fetch(apiBase + path, {
    method: method || 'GET',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store'
  }).then(function (r) {
    return r.json().then(function (data) {
      if (!r.ok) throw new Error(data.error || 'No se pudo completar la operación')
      return data
    })
  }).catch(function (error) {
    if (error instanceof TypeError) throw new Error('No se pudo conectar al servicio de usuarios. Inténtalo de nuevo.')
    throw error
  })
}
function rememberedProfile (value) {
  try {
    if (value !== undefined) localStorage.setItem('tv-center-profile:' + apiBase, value)
    return localStorage.getItem('tv-center-profile:' + apiBase) || ''
  } catch (_) { return '' }
}
function useDialogFocus (selector, fallback) {
  useLayoutEffect(function () {
    var previous = document.activeElement
    document.querySelector(selector).focus()
    return function () {
      var target = previous && document.documentElement.contains(previous) ? previous : document.querySelector(fallback)
      if (target) target.focus()
    }
  }, [])
}

function TorrentCard ({ item, lang, onOpen }) {
  var [poster, setPoster] = useState(undefined)
  useEffect(function () {
    var active = true
    setPoster(undefined)
    posterFor(item, lang).then(function (url) { if (active) setPoster(url) })
    return function () { active = false }
  }, [item.id, item.title, item.imdb, lang])
  return <div className={'card' + (poster === null ? ' txt' : '')} tabIndex={0} role="link" title="Abrir en Webtor" onClick={function () { location.assign(webtorUrl(item.magnet)) }}>
    {poster === null ? <>
      <span className="name">{item.title}</span><span className="meta">{item.description}</span>
    </> : <>
      <img loading="lazy" alt="" src={poster || undefined} onError={function () { setPoster(null) }} />
      <div className="t">{titleOf(item.title) || item.title}</div><div className="m">{item.description}</div>
    </>}
    <button className="card-options" onClick={function (e) { e.stopPropagation(); onOpen(item) }} aria-label={'Opciones de ' + item.title}>Opciones</button>
  </div>
}

function TorrentDialog ({ item, lists, busy, onToggle, onDownload, onClose }) {
  var [downloading, setDownloading] = useState(false)
  var [copied, setCopied] = useState(false)
  var [status, setStatus] = useState('')
  useDialogFocus('#tdownload', '.card, #q')
  function copyMagnet () {
    var input = document.getElementById('tmagnet')
    input.select()
    var result = navigator.clipboard ? navigator.clipboard.writeText(input.value) : document.execCommand('copy')
    Promise.resolve(result).then(function () { setCopied(true) }).catch(function () { setStatus('No se pudo copiar el magnet.') })
  }
  return <section id="tdlg" className="open" role="dialog" aria-modal="true" aria-label="Torrent">
    <div className="box">
      <strong id="tname">{item.title}</strong>
      <span id="tmeta" className="meta">{item.description}</span>
      <input id="tmagnet" readOnly value={item.magnet} aria-label="Magnet" />
      <div className="row">{Object.keys(listNames).map(function (name) {
        var present = lists && lists[name].some(function (it) { return it.id.toLowerCase() === String(item.id).toLowerCase() })
        return <button key={name} id={{ favorites: 'tfavorite', downloaded: 'tdownloaded', wishlist: 'twishlist' }[name]} data-list={name}
          aria-pressed={!!present} disabled={!lists || busy} onClick={function () {
            setStatus('Guardando…')
            onToggle(name).then(setStatus).catch(function (error) { setStatus(error.message) })
          }}>{(present ? 'Quitar de ' : 'Añadir a ') + listNames[name].toLowerCase()}</button>
      })}</div>
      <span id="tstatus" role="status" aria-live="polite">{status || (lists ? 'Descargado es una marca manual.' : 'Selecciona un usuario para guardar tus listas.')}</span>
      <div className="row">
        <button id="tdownload" disabled={downloading} onClick={function () {
          setDownloading(true)
          setStatus('Enviando torrent…')
          onDownload(item).catch(function (error) { setStatus(error.message); setDownloading(false) })
        }}>{downloading ? 'Enviando…' : 'Descargar'}</button>
        <button id="tcopy" onClick={copyMagnet}>{copied ? 'Copiado' : 'Copiar magnet'}</button>
        <a id="topen" className="btn" href={webtorUrl(item.magnet)}>Abrir en Webtor</a>
        <button id="tclose" onClick={onClose}>Cerrar</button>
      </div>
    </div>
  </section>
}

function Downloads ({ base, onServer, onOpen }) {
  var [value, setValue] = useState(base), [items, setItems] = useState([]), [status, setStatus] = useState('Cargando descargas…')
  var [refresh, setRefresh] = useState(0)
  useEffect(function () {
    var active = true, timer
    setItems([])
    setStatus('Cargando descargas…')
    function load () {
      torrRequest(base, 'list').then(function (data) {
        if (!active) return
        setItems(data)
        setStatus(data.length ? '' : 'Todavía no hay descargas. Abre un torrent del catálogo y pulsa Descargar.')
      }).catch(function (error) { if (active) setStatus(error.message) }).then(function () {
        if (active) timer = setTimeout(load, 5000)
      })
    }
    load()
    return function () { active = false; clearTimeout(timer) }
  }, [base, refresh])
  return <>
    <form id="downloads-config" onSubmit={function (e) {
      e.preventDefault()
      try {
        var next = torrServerUrl(value, location.href)
        localStorage.setItem('tv-center-torrserver', next)
        onServer(next)
        setRefresh(function (n) { return n + 1 })
      } catch (error) { setStatus(error.message) }
    }}>
      <label htmlFor="tserver">Servidor de descargas</label>
      <input id="tserver" value={value} required onChange={function (e) { setValue(e.target.value) }} />
      <button type="submit">Conectar / actualizar</button>
      <p>TorrServer guarda los torrents y reproduce mientras descarga. Su caché no es una copia permanente del vídeo.</p>
      <p role="status">{status}</p>
    </form>
    <main id="grid">{items.map(function (item) {
      return <div key={item.hash} className="card txt" tabIndex={0} role="button" onClick={function () { onOpen(item) }}>
        <span className="name">{item.title || item.name || item.hash}</span>
        <span className="meta">{downloadStatus(item)}</span>
      </div>
    })}</main>
  </>
}
function downloadStatus (item) {
  var states = ['Añadido', 'Buscando archivos…', 'Preparando vídeo…', 'Disponible para reproducir', 'Inactivo', 'Guardado']
  return (states[item.stat] || 'Esperando estado') + ' · Caché: ' + fmtSize(item.preloaded_bytes || 0) + ' · ' + fmtSize(item.download_speed || 0) + '/s'
}
function DownloadDialog ({ base, item, onPlay, onClose }) {
  var [info, setInfo] = useState(item), [status, setStatus] = useState('Buscando archivos…'), [refresh, setRefresh] = useState(0)
  useDialogFocus('#dclose', '.card, #view')
  useEffect(function () {
    var active = true, timer
    function load () {
      torrRequest(base, 'stat', item).then(function (data) {
        if (!active) return
        setInfo(data)
        setStatus(videoFiles(data).length ? '' : 'No hay archivos de vídeo disponibles todavía. Comprueba los peers y reintenta.')
        timer = setTimeout(load, 5000)
      }).catch(function (error) { if (active) setStatus(error.message) })
    }
    load()
    return function () { active = false; clearTimeout(timer) }
  }, [base, item.hash, refresh])
  return <section id="tdlg" className="open" role="dialog" aria-modal="true" aria-label="Descarga">
    <div className="box">
      <strong>{info.title || info.name || info.hash}</strong>
      <span className="meta">{downloadStatus(info)}</span>
      <span role="status">{status}</span>
      <div className="download-files">{videoFiles(info).map(function (file) {
        return <button key={file.id} onClick={function () { onPlay(torrentStream(base, info.hash, file.id)) }}>{file.path} · {fmtSize(file.length || 0)}</button>
      })}</div>
      <div className="row">
        <button onClick={function () { setStatus('Buscando archivos…'); setRefresh(function (n) { return n + 1 }) }}>Actualizar archivos</button>
        <button id="dclose" onClick={onClose}>Cerrar</button>
      </div>
    </div>
  </section>
}

function ProfileDialog ({ onSave, onClose }) {
  var [name, setName] = useState('')
  var [status, setStatus] = useState('')
  var [busy, setBusy] = useState(false)
  useDialogFocus('#pname', '#pnew')
  function save (event) {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) { setStatus('Escribe un alias'); return }
    setBusy(true)
    setStatus('Guardando…')
    onSave(name.trim()).then(onClose).catch(function (error) {
      setStatus(error.message)
      setBusy(false)
    })
  }
  return <section id="pdlg" className="open" role="dialog" aria-modal="true" aria-labelledby="pheading">
    <form id="pform" onSubmit={save}>
      <strong id="pheading">Nuevo usuario anónimo</strong>
      <label htmlFor="pname">Alias (sin contraseña)</label>
      <input id="pname" maxLength={40} required autoComplete="off" placeholder="Usuario 1" value={name} onChange={function (e) { setName(e.target.value) }} />
      <span>Los perfiles y sus listas son compartidos desde cualquier dispositivo o red, sin contraseña.</span>
      <span id="pstatus" role="status" aria-live="polite">{status}</span>
      <div className="row">
        <button id="psave" type="submit" disabled={busy}>Crear usuario</button>
        <button id="pcancel" type="button" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  </section>
}

function PlayerDialog ({ initialUrl, onClose }) {
  var [value, setValue] = useState(initialUrl)
  var [status, setStatus] = useState('')
  var videoRef = useRef(null), request = useRef(0)
  useDialogFocus('#vurl', '#vopen')
  function play (value) {
    var url
    try { url = mediaUrl(value, location.href) } catch (error) { setStatus(error.message); return }
    var video = videoRef.current, version = ++request.current
    setStatus('Cargando vídeo…')
    video.src = url
    video.focus()
    var result = video.play()
    if (result && result.catch) result.catch(function (error) {
      if (version !== request.current) return
      setStatus(error.name === 'NotAllowedError' ? 'Pulsa Reproducir en los controles del vídeo.' : 'No se pudo reproducir. Revisa la URL y los formatos compatibles con tu TV.')
    })
  }
  useEffect(function () {
    var video = videoRef.current
    if (initialUrl) play(initialUrl)
    return function () {
      request.current++
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [])
  return <section id="vdlg" className="open" role="dialog" aria-modal="true" aria-labelledby="vheading">
    <form id="vform" onSubmit={function (e) { e.preventDefault(); play(value) }}>
      <strong id="vheading">Reproducir vídeo</strong>
      <label htmlFor="vurl">URL del vídeo o del stream</label>
      <input id="vurl" required autoComplete="off" placeholder="https://… o /media/pelicula.mp4" value={value} onChange={function (e) { setValue(e.target.value) }} />
      <div className="row"><button type="submit">Reproducir</button><button id="vclose" type="button" onClick={onClose}>Cerrar</button></div>
      <video id="player" ref={videoRef} controls playsInline preload="metadata" tabIndex={0} aria-label="Reproductor de vídeo"
        onPlaying={function () { setStatus('') }} onError={function () {
          if (videoRef.current.getAttribute('src')) setStatus('No se pudo cargar el vídeo. Revisa la URL, la conexión y los formatos compatibles con tu TV.')
        }} />
      <span id="vstatus" role="status" aria-live="polite">{status}</span>
    </form>
  </section>
}

function App () {
  var [source, setSource] = useState('rarbg'), [lang, setLang] = useState('es'), [minSeeds, setMinSeeds] = useState(5)
  var [draft, setDraft] = useState(''), [query, setQuery] = useState(''), searchTimer = useRef(null)
  var [items, setItems] = useState([]), [searchStatus, setSearchStatus] = useState('')
  var [server, setServer] = useState(function () {
    try { return torrServerUrl(localStorage.getItem('tv-center-torrserver') || '/torrent', location.href) } catch (_) { return new URL('/torrent', location.href).href }
  })
  var [download, setDownload] = useState(null)
  var [view, setView] = useState('catalog'), [torrent, setTorrent] = useState(null)
  var [profiles, setProfiles] = useState(null), [profileId, setProfileId] = useState(''), [lists, setLists] = useState(null)
  var [accountStatus, setAccountStatus] = useState('Cargando usuarios…'), [profileError, setProfileError] = useState(false)
  var [profileOpen, setProfileOpen] = useState(false), [listBusy, setListBusy] = useState(false)
  var profileReq = useRef(0), listLock = useRef(false)
  var [player, setPlayer] = useState(function () {
    var url = new URL(location.href).searchParams.get('play')
    return url ? { url: url } : null
  })

  useEffect(function () {
    searchTimer.current = setTimeout(function () { setQuery(draft.trim()) }, 500)
    return function () { clearTimeout(searchTimer.current) }
  }, [draft])
  useEffect(function () {
    if (view !== 'catalog') return
    var active = true
    setItems([])
    setSearchStatus('Cargando…')
    searchTorrents({ source: source, lang: lang, minSeeds: minSeeds, query: query }).then(function (results) {
      if (!active) return
      setItems(results)
      setSearchStatus(results.length ? '' : 'Sin resultados con estos filtros')
    }).catch(function () {
      if (active) setSearchStatus('No se pudo cargar la fuente. Prueba con otra o revisa la conexión.')
    })
    return function () { active = false }
  }, [source, lang, minSeeds, query, view])

  function selectProfile (id) {
    var version = ++profileReq.current
    setProfileId(id)
    setLists(null)
    rememberedProfile(id)
    if (!id) { setAccountStatus('Crea un usuario para guardar tus listas.'); return Promise.resolve() }
    setAccountStatus('Cargando listas…')
    return api('/api/profiles/' + enc(id) + '/lists').then(function (data) {
      if (version !== profileReq.current) return
      setLists(data.lists)
      setAccountStatus('Perfiles compartidos entre dispositivos y redes · Descargados se marca manualmente.')
    }).catch(function (error) {
      if (version === profileReq.current) setAccountStatus(error.message)
    })
  }
  function loadProfiles (preferred) {
    setAccountStatus('Cargando usuarios…')
    setProfileError(false)
    return api('/api/profiles').then(function (data) {
      setProfiles(data.profiles)
      var wanted = preferred || rememberedProfile()
      return selectProfile(data.profiles.some(function (p) { return p.id === wanted }) ? wanted : (data.profiles[0] || {}).id || '')
    }).catch(function (error) {
      setAccountStatus(error.message)
      setProfileError(true)
      throw error
    })
  }
  useEffect(function () {
    if (apiBase) loadProfiles().catch(function () {})
    else setAccountStatus('Listas no disponibles: falta configurar la URL del backend.')
  }, [])
  function toggleList (name) {
    if (!lists || !torrent || listLock.current) return Promise.resolve('')
    var item = torrent, id = profileId, version = profileReq.current
    var hash = String(item.id).toLowerCase()
    var exists = lists[name].some(function (it) { return it.id.toLowerCase() === hash })
    listLock.current = true
    setListBusy(true)
    return api('/api/profiles/' + enc(id) + '/lists/' + name + '/' + enc(hash), exists ? 'DELETE' : 'PUT', exists ? undefined : item).then(function () {
      if (version !== profileReq.current) return ''
      setLists(function (current) {
        if (!current || version !== profileReq.current) return current
        var next = Object.assign({}, current)
        next[name] = current[name].filter(function (it) { return it.id.toLowerCase() !== hash })
        if (!exists) next[name].unshift(item)
        return next
      })
      return exists ? 'Quitado de la lista' : 'Guardado en la lista'
    }).catch(function (error) {
      if (version === profileReq.current) throw error
      return ''
    }).then(function (message) {
      listLock.current = false; setListBusy(false)
      return message
    }, function (error) {
      listLock.current = false; setListBusy(false)
      throw error
    })
  }

  useEffect(function () {
    function onKey (event) {
      remoteKey(event, function (id) {
        if (id === 'vdlg') setPlayer(null)
        else if (id === 'pdlg') setProfileOpen(false)
        else { setTorrent(null); setDownload(null) }
      })
    }
    document.addEventListener('keydown', onKey)
    return function () { document.removeEventListener('keydown', onKey) }
  }, [])

  var visible = view === 'catalog' ? items : lists && lists[view] ? lists[view] : []
  var gridStatus = view === 'catalog' ? searchStatus : lists ? 'Esta lista está vacía' : 'Selecciona un usuario y espera a que se carguen sus listas.'
  return <>
    <header>
      <h1>TV Center</h1>
      <button id="vopen" onClick={function () { setPlayer({ url: '' }) }}>Reproducir URL</button>
      <label>Usuario <select id="profile" aria-label="Usuario" disabled={profiles === null} value={profileId} onChange={function (e) { selectProfile(e.target.value) }}>
        <option value="">{profiles === null ? 'Sin perfil' : 'Selecciona usuario'}</option>
        {(profiles || []).map(function (profile) {
          var duplicate = profiles.some(function (p) { return p.id !== profile.id && p.name.toLowerCase() === profile.name.toLowerCase() })
          return <option key={profile.id} value={profile.id}>{profile.name + (duplicate ? ' · ' + profile.id.slice(0, 8) : '')}</option>
        })}
      </select></label>
      <button id="pnew" disabled={!profileError && profiles === null} onClick={function () {
        if (profileError) loadProfiles().catch(function () {})
        else setProfileOpen(true)
      }}>{profileError ? 'Reintentar usuarios' : 'Nuevo usuario'}</button>
      <label>Ver <select id="view" aria-label="Catálogo o listas" value={view} onChange={function (e) { setView(e.target.value) }}>
        <option value="catalog">Catálogo</option>
        <option value="downloads">Descargas</option>
        {Object.keys(listNames).map(function (name) { return <option key={name} value={name} disabled={!lists}>{listNames[name] + (lists ? ' (' + lists[name].length + ')' : '')}</option> })}
      </select></label>
      <input id="q" type="search" placeholder="Buscar torrents…" aria-label="Buscar" value={draft} onChange={function (e) { setDraft(e.target.value) }} onKeyDown={function (e) {
        if (e.key === 'Enter') { clearTimeout(searchTimer.current); setQuery(draft.trim()) }
      }} />
      <label>Fuente <select id="source" aria-label="Fuente de datos" value={source} onChange={function (e) { setSource(e.target.value) }}>
        <option value="rarbg">The RarBg</option><option value="ybt">YourBittorrent</option><option value="csv">torrents-csv</option>
      </select></label>
      <label>Idioma <select id="lang" aria-label="Idioma" value={lang} onChange={function (e) { setLang(e.target.value) }}>
        <option value="es">Español (España)</option><option value="en">Inglés</option><option value="ru">Ruso</option><option value="all">Cualquiera</option>
      </select></label>
      <label>Seeds ≥ <select id="seeds" aria-label="Seeds mínimos" value={minSeeds} onChange={function (e) { setMinSeeds(+e.target.value) }}>
        {[0, 1, 5, 10, 25, 50, 100].map(function (n) { return <option key={n} value={n}>{n}</option> })}
      </select></label>
    </header>
    <p id="account-status" role="status" aria-live="polite">{accountStatus}</p>
    {view === 'downloads' ? <Downloads base={server} onServer={function (value) { setServer(value); setDownload(null) }} onOpen={setDownload} /> : <main id="grid" aria-live="polite">{visible.length ? visible.map(function (item) {
      return <TorrentCard key={item.id} item={item} lang={lang} onOpen={setTorrent} />
    }) : gridStatus}</main>}
    {torrent && <TorrentDialog key={torrent.id} item={torrent} lists={lists} busy={listBusy} onToggle={toggleList} onDownload={function (item) {
      return torrRequest(server, 'add', item).then(function (result) {
        setTorrent(null)
        setView('downloads')
        setDownload(result)
      })
    }} onClose={function () { setTorrent(null) }} />}
    {download && <DownloadDialog key={server + download.hash} base={server} item={download} onPlay={function (url) { setPlayer({ url: url }) }} onClose={function () { setDownload(null) }} />}
    {profileOpen && <ProfileDialog onSave={function (name) {
      return api('/api/profiles', 'POST', { name: name }).then(function (data) { return loadProfiles(data.profile.id) })
    }} onClose={function () { setProfileOpen(false) }} />}
    {player && <PlayerDialog initialUrl={player.url} onClose={function () { setPlayer(null) }} />}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
