import React, { useEffect, useRef, useState } from 'react'
import { Button } from './components/Button.jsx'
import { Select } from './components/Select.jsx'
import { createRoot } from 'react-dom/client'
import { api, apiBase, listNames, rememberedProfile } from './api.js'
import { libraryItem, searchTorrents } from './catalog.js'
import { remoteKey } from './remote.js'
import { rememberedServer } from './config.js'
import { torrRequest } from './torrserver.js'
import { DownloadDialog, Downloads } from './components/Downloads.jsx'
import { PlayerDialog } from './components/PlayerDialog.jsx'
import { ProfileDialog } from './components/ProfileDialog.jsx'
import { SourcesDialog } from './components/SourcesDialog.jsx'
import { TorrentCard } from './components/TorrentCard.jsx'
import { MediaCard } from './components/MediaCard.jsx'
import { MediaDialog } from './components/MediaDialog.jsx'
import { TorrentDialog } from './components/TorrentDialog.jsx'
import defaultLanguages from '../../backend/languages.mjs'
import './styles.css'

var enc = encodeURIComponent
if (/Tizen|SMART-TV|Web0S/.test(navigator.userAgent)) document.documentElement.classList.add('tv')

function App () {
  var [source, setSource] = useState(apiBase ? 'imdb' : 'rarbg'), [lang, setLang] = useState('Spanish'), [minSeeds, setMinSeeds] = useState(5)
  var [draft, setDraft] = useState(''), [query, setQuery] = useState(''), searchTimer = useRef(null)
  var [items, setItems] = useState([]), [searchStatus, setSearchStatus] = useState('')
  var [type, setType] = useState('all')
  var typeSupported = source === 'imdb' || source === 'rarbg' || source === 'ybt', searchType = typeSupported ? type : 'all'
  var [sources, setSources] = useState([]), [sourcesOpen, setSourcesOpen] = useState(false)
  var [languages, setLanguages] = useState(defaultLanguages) // the API copy replaces the bundled one when reachable
  var [server, setServer] = useState(rememberedServer)
  var [download, setDownload] = useState(null), [removed, setRemoved] = useState(0)
  var [view, setView] = useState('catalog'), [torrent, setTorrent] = useState(null)
  var [media, setMedia] = useState(null)
  var [profiles, setProfiles] = useState(null), [profileId, setProfileId] = useState(''), [lists, setLists] = useState(null)
  var [progress, setProgress] = useState([]) // newest first: { id, file, path, position, duration, finished, updatedAt }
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
    var custom = sources.filter(function (s) { return s.id === source })[0]
    var search = source === 'imdb' ? api('/api/media' + (searchType === 'all' ? '' : '?type=' + searchType)).then(function (data) { return data.items }) :
      searchTorrents({ source: source, custom: custom, proxy: apiBase + '/api/rarbg', type: searchType, lang: lang, languages: languages, minSeeds: minSeeds, query: query })
    search.then(function (results) {
      if (!active) return
      setItems(results)
      setSearchStatus(results.length ? '' : 'Sin resultados con estos filtros')
    }).catch(function () {
      if (!active) return
      if (source === 'imdb') { setSource('rarbg'); return } // static browsing remains available without the media API
      setSearchStatus('No se pudo cargar la fuente. Prueba con otra o revisa la conexión.')
    })
    return function () { active = false }
  }, [source, searchType, lang, minSeeds, query, view]) // sources/languages only matter when source/lang change

  function selectProfile (id) {
    var version = ++profileReq.current
    setProfileId(id)
    setLists(null)
    setProgress([])
    rememberedProfile(id)
    if (id) api('/api/profiles/' + enc(id) + '/progress').then(function (data) {
      if (version === profileReq.current) setProgress(data.progress)
    }).catch(function () {}) // optional: older Workers have no progress route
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
    if (apiBase) api('/api/sources').then(function (data) { setSources(data.sources) }).catch(function () {})
    if (apiBase) api('/api/languages').then(function (data) {
      if (!data.languages || typeof data.languages !== 'object') return
      setLanguages(data.languages)
      setLang(function (current) { return current === 'all' || data.languages[current] ? current : Object.keys(data.languages)[0] || 'all' })
    }).catch(function () {})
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
    return (exists ? Promise.resolve(item) : libraryItem(item, { source: source, lang: lang, wiki: wikiOf(lang) })).then(function (entry) {
      item = entry
      return api('/api/profiles/' + enc(id) + '/lists/' + name + '/' + enc(hash), exists ? 'DELETE' : 'PUT', exists ? undefined : item)
    }).then(function () {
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

  function wikiOf (key) { return (languages[key] || {}).wiki || 'en' }
  function progressOf (id, file) {
    id = String(id).toLowerCase()
    return progress.filter(function (p) { return p.id === id && (file === undefined || p.file === file) })[0]
  }
  function saveProgress (target, position, duration) {
    var id = profileId, version = profileReq.current
    if (!id) return
    var entry = { id: target.hash, file: target.file, path: target.path, position: position, duration: duration, finished: position >= duration * 0.9, updatedAt: new Date().toISOString() }
    setProgress(function (list) {
      if (version !== profileReq.current) return list
      return [entry].concat(list.filter(function (p) { return p.id !== entry.id || p.file !== entry.file }))
    })
    api('/api/profiles/' + enc(id) + '/progress/' + target.hash + '/' + target.file, 'PUT', { path: target.path, position: position, duration: duration }).catch(function () {})
  }

  useEffect(function () {
    function onKey (event) {
      remoteKey(event, function (id) {
        if (id === 'vdlg') setPlayer(null)
        else if (id === 'pdlg') setProfileOpen(false)
        else if (id === 'sdlg') setSourcesOpen(false)
        else if (id === 'mdlg') setMedia(null)
        else { setTorrent(null); setDownload(null) }
      })
    }
    if (document.documentElement.classList.contains('tv') && document.activeElement === document.body) document.querySelector('#q').focus()
    document.addEventListener('keydown', onKey)
    return function () { document.removeEventListener('keydown', onKey) }
  }, [])

  var visible = view === 'catalog' ? items : lists && lists[view] ? lists[view] : []
  var gridStatus = view === 'catalog' ? searchStatus : lists ? 'Esta lista está vacía' : 'Selecciona un usuario y espera a que se carguen sus listas.'
  return <>
    <header>
      <h1>TV Center</h1>
      <Button id="vopen" onClick={function () { setPlayer({ url: '' }) }}>Reproducir URL</Button>
      <label>Usuario <Select id="profile" aria-label="Usuario" disabled={profiles === null} value={profileId} onChange={function (e) { selectProfile(e.target.value) }}>
        <option value="">{profiles === null ? 'Sin perfil' : 'Selecciona usuario'}</option>
        {(profiles || []).map(function (profile) {
          var duplicate = profiles.some(function (p) { return p.id !== profile.id && p.name.toLowerCase() === profile.name.toLowerCase() })
          return <option key={profile.id} value={profile.id}>{profile.name + (duplicate ? ' · ' + profile.id.slice(0, 8) : '')}</option>
        })}
      </Select></label>
      <Button id="pnew" disabled={!profileError && profiles === null} onClick={function () {
        if (profileError) loadProfiles().catch(function () {})
        else setProfileOpen(true)
      }}>{profileError ? 'Reintentar usuarios' : 'Nuevo usuario'}</Button>
      <label>Ver <Select id="view" aria-label="Catálogo o listas" value={view} onChange={function (e) { setView(e.target.value) }}>
        <option value="catalog">Catálogo</option>
        <option value="downloads">Descargas</option>
        {Object.keys(listNames).map(function (name) { return <option key={name} value={name} disabled={!lists}>{listNames[name] + (lists ? ' (' + lists[name].length + ')' : '')}</option> })}
      </Select></label>
      <input id="q" type="search" placeholder={source === 'imdb' ? 'Catálogo IMDb · filtra por tipo' : 'Buscar torrents…'} readOnly={source === 'imdb'} aria-label="Buscar" value={source === 'imdb' ? '' : draft} onChange={function (e) { setDraft(e.target.value) }} onKeyDown={function (e) {
        if (e.key === 'Enter') { clearTimeout(searchTimer.current); setQuery(draft.trim()) }
      }} />
      <label>Fuente <Select id="source" aria-label="Fuente de datos" value={source} onChange={function (e) { setSource(e.target.value) }}>
        <option value="imdb" disabled={!apiBase}>IMDb</option>
        <option value="rarbg">The RarBg</option><option value="ybt">YourBittorrent</option><option value="csv">torrents-csv</option>
        {sources.map(function (s) { return <option key={s.id} value={s.id}>{s.name}</option> })}
      </Select></label>
      <Button id="sopen" onClick={function () { setSourcesOpen(true) }}>Fuentes</Button>
      <label>Tipo <Select id="type" aria-label="Tipo de contenido" value={view === 'catalog' ? searchType : 'all'} disabled={view !== 'catalog' || !typeSupported} title={view !== 'catalog' ? 'El tipo se aplica a la búsqueda del catálogo' : !typeSupported ? 'Esta fuente no permite filtrar por tipo' : undefined} onChange={function (e) { setType(e.target.value) }}>
        <option value="all">Todos</option><option value="movie">Películas</option><option value="series">Series</option>
      </Select></label>
      <label>Idioma <Select id="lang" disabled={source === 'imdb'} aria-label="Idioma" value={source === 'imdb' ? 'all' : lang} onChange={function (e) { setLang(e.target.value) }}>
        {Object.keys(languages).map(function (key) { return <option key={key} value={key}>{languages[key].label}</option> })}
        <option value="all">Cualquiera</option>
      </Select></label>
      <label>Seeds ≥ <Select id="seeds" disabled={source === 'imdb'} aria-label="Seeds mínimos" value={source === 'imdb' ? 0 : minSeeds} onChange={function (e) { setMinSeeds(+e.target.value) }}>
        {[0, 1, 5, 10, 25, 50, 100].map(function (n) { return <option key={n} value={n}>{n}</option> })}
      </Select></label>
    </header>
    <p id="account-status" role="status" aria-live="polite">{accountStatus}</p>
    {view === 'downloads' ? <Downloads key={removed} base={server} onServer={function (value) { setServer(value); setDownload(null) }} onOpen={setDownload} /> : <main id="grid" aria-live="polite">{visible.length ? visible.map(function (item) {
      if (view === 'catalog' && source === 'imdb') return <MediaCard key={item.id} item={item} onOpen={setMedia} />
      return <TorrentCard key={item.id} item={item} wiki={wikiOf(lang)} progress={progressOf(item.id)} onOpen={setTorrent} />
    }) : gridStatus}</main>}
    {view === 'catalog' && source === 'imdb' && <p className="media-credit">Datos de <a href="https://www.imdb.com/">IMDb</a>, para uso personal y no comercial · Carátulas de Cinemeta · 20.000 títulos más votados en la carga inicial.</p>}
    {media && <MediaDialog key={media.id} item={media} onSelect={function (item) { setMedia(null); setTorrent(item) }} onClose={function () { setMedia(null) }} />}
    {torrent && <TorrentDialog key={torrent.id} item={torrent} lists={lists} busy={listBusy} onToggle={toggleList} onDownload={function (item) {
      return torrRequest(server, 'add', item).then(function (result) {
        setTorrent(null)
        setView('downloads')
        setDownload(result)
      })
    }} onClose={function () { setTorrent(null) }} />}
    {download && <DownloadDialog key={server + download.hash} base={server} item={download} progress={function (file) { return progressOf(download.hash, file) }} onPlay={function (url, file) {
      var hash = download.hash.toLowerCase(), saved = progressOf(hash, file.id)
      setPlayer({ url: url, start: saved && !saved.finished ? Math.max(0, saved.position - 5) : 0, target: { hash: hash, file: file.id, path: file.path }, subtitles: { base: server, hash: hash, file: file.id } })
    }} onRemove={function () {
      setDownload(null)
      setRemoved(function (n) { return n + 1 }) // remount reloads the list now instead of on the next 5s poll
    }} onClose={function () { setDownload(null) }} />}
    {profileOpen && <ProfileDialog onSave={function (name) {
      return api('/api/profiles', 'POST', { name: name }).then(function (data) { return loadProfiles(data.profile.id) })
    }} onClose={function () { setProfileOpen(false) }} />}
    {sourcesOpen && <SourcesDialog sources={sources} onAdd={function (config) {
      return api('/api/sources', 'POST', config).then(function (data) { setSources(function (list) { return list.concat(data.source) }) })
    }} onRemove={function (id) {
      return api('/api/sources/' + enc(id), 'DELETE').then(function () {
        setSources(function (list) { return list.filter(function (s) { return s.id !== id }) })
        if (source === id) setSource('rarbg')
      })
    }} onClose={function () { setSourcesOpen(false) }} />}
    {player && <PlayerDialog initialUrl={player.url} start={player.start} subtitles={player.subtitles} onProgress={player.target && function (position, duration) { saveProgress(player.target, position, duration) }} onClose={function () { setPlayer(null) }} />}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
