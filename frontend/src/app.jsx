import { ExitDialog } from './components/ExitDialog.jsx'
import { LoginDialog } from './components/LoginDialog.jsx'
import { Input } from './components/Input.jsx'
import React, { useEffect, useRef, useState } from 'react'
import { FilterBar } from './components/FilterBar.jsx'
import { FilterSheet } from './components/FilterSheet.jsx'
import { BottomNav } from './components/BottomNav.jsx'
import { Toast } from './components/Toast.jsx'
import { audioPlayable, audioTrack, evaluateSource, videoPlayable } from './releases.js'
import { bestSource, rankSources, releaseBadges, catalogMetadata, catalogPage, filterUrl, parseReleaseName, readFilters } from './filters.js'
import { AppHeader } from './components/AppHeader.jsx'
import { HeaderPanel } from './components/HeaderPanel.jsx'
import { Button } from './components/Button.jsx'
import { Select } from './components/Select.jsx'
import { createRoot } from 'react-dom/client'
import { api, apiBase, listNames, rememberedProfile } from './api.js'
import { catalogMatch, continueItems, favoriteItems, libraryItem, progressItem, searchTorrents } from './catalog.js'
import { canPlay, featuredPath, mediaPath, nextEpisode, seriesContext, switchesAudio } from './media.js'
import { remember } from './cache.js'
import { remoteKey, validateInputs } from './remote.js'
import { rememberedServer } from './config.js'
import { convertsAudio, pickVideo, torrRequest, torrentStream } from './torrserver.js'
import { DownloadDialog, Downloads } from './components/Downloads.jsx'
import { PlayerDialog } from './components/PlayerDialog.jsx'
import { ProfileDialog } from './components/ProfileDialog.jsx'
import { SourcesDialog } from './components/SourcesDialog.jsx'
import { TitleCard } from './components/TitleCard.jsx'
import { ContinueWatching } from './components/ContinueWatching.jsx'
import { Credits } from './components/Credits.jsx'
import { Featured } from './components/Featured.jsx'
import { TitleDrawer } from './components/TitleDrawer.jsx'
import { TorrentDialog } from './components/TorrentDialog.jsx'
import defaultLanguages from '../../backend/languages.mjs'
import './styles.css'

var enc = encodeURIComponent
if (/Tizen|SMART-TV|Web0S/.test(navigator.userAgent)) document.documentElement.classList.add('tv')

function App () {
  var [source, setSource] = useState(apiBase ? 'imdb' : 'rarbg'), [minSeeds, setMinSeeds] = useState(5)
  var [filters, setFilters] = useState(function () { return readFilters(location.href) })
  var [draft, setDraft] = useState(filters.query), searchTimer = useRef(null)
  var [metadata, setMetadata] = useState(null)
  var [items, setItems] = useState([]), [searchStatus, setSearchStatus] = useState('Cargando…'), [retry, setRetry] = useState(0)
  var [next, setNext] = useState(null), [more, setMore] = useState('') // IMDb catalog: next page number; Cargar más status
  var [featured, setFeatured] = useState([]), focusAt = useRef(null), searchKey = useRef('') // new card IDs to focus; query a Cargar más answer belongs to
  searchKey.current = [source, searchType, searchLang, searchSeeds, query].join('|')
  var imdb = source === 'imdb', type = filters.type, query = filters.query
  var typeSupported = source === 'imdb' || source === 'rarbg' || source === 'ybt', searchType = typeSupported ? type : 'all'
  var [sources, setSources] = useState([]), [sourcesOpen, setSourcesOpen] = useState(false)
  var [languages, setLanguages] = useState(defaultLanguages) // the API copy replaces the bundled one when reachable
  var [server, setServer] = useState(rememberedServer)
  var [download, setDownload] = useState(null), [removed, setRemoved] = useState(0)
  var [view, setView] = useState('catalog'), [torrent, setTorrent] = useState(null)
  var [exitOpen, setExitOpen] = useState(false), [loginOpen, setLoginOpen] = useState(false)
  var [sheet, setSheet] = useState(false) // phone filter sheet
  var [toast, setToast] = useState(null), latest = useRef({}) // latest: current toggleList/saveProgress for Deshacer
  var [panel, setPanel] = useState(''), [resume, setResume] = useState(null) // resume: Continuar viendo entry in the options panel
  var [media, setMedia] = useState(null), mediaRef = useRef(null) // media: title open in the drawer (?titulo=)
  mediaRef.current = media
  var [badges, setBadges] = useState({})
  var [inspections, setInspections] = useState({})
  useEffect(function () { setInspections({}) }, [server])
  function rememberBadges (id, releases) {
    var summary = releaseBadges(releases)
    setBadges(function (current) { return { ...current, [id]: summary } })
  }
  var [profiles, setProfiles] = useState(null), [profileId, setProfileId] = useState(''), [lists, setLists] = useState(null)
  var [titles, setTitles] = useState(null), [favoriteStatus, setFavoriteStatus] = useState('')
  var [progressReady, setProgressReady] = useState(false)
  var [progress, setProgress] = useState([]) // newest first: { id, file, path, position, duration, finished, updatedAt }
  var [continueMetadata, setContinueMetadata] = useState({}), resumeReq = useRef(0)
  useEffect(function () {
    var active = true
    continueItems(progress, lists, continueMetadata).forEach(function (entry) {
      var id = entry.item.imdb
      if (!/^tt\d+$/.test(id || '') || !parseReleaseName(entry.progress.path).episode || Object.prototype.hasOwnProperty.call(continueMetadata, id)) return
      catalogMatch({ id: id, title: entry.title, type: 'series' }, true).then(function (meta) {
        if (active) setContinueMetadata(function (current) {
          return Object.prototype.hasOwnProperty.call(current, id) ? current : Object.assign({}, current, { [id]: meta })
        })
      })
    })
    return function () { active = false }
  }, [progress, lists, continueMetadata])
  var [accountStatus, setAccountStatus] = useState('Cargando usuarios…'), [profileError, setProfileError] = useState(false)
  var [profileOpen, setProfileOpen] = useState(false), [listBusy, setListBusy] = useState(false)
  var profileReq = useRef(0), listLock = useRef(false)
  var [player, setPlayer] = useState(function () {
    var url = new URL(location.href).searchParams.get('play')
    return url ? { url: url } : null
  })
  var playerRef = useRef(null)
  playerRef.current = player

  var lang = filters.lang === 'all' || filters.lang === 'vose' || Object.keys(languages).includes(filters.lang)
    ? filters.lang : Object.keys(languages)[0] || 'all'
  var searchLang = imdb ? 'all' : lang, searchSeeds = imdb ? 0 : minSeeds

  function changeUrl (href, state, replace) {
    if (href === location.href) return
    try { history[replace ? 'replaceState' : 'pushState'](state, '', href) } catch (error) {
      if (error.name !== 'SecurityError') throw error // Some local TV widgets disallow URL changes.
    }
  }
  function changeFilters (patch) {
    var next = Object.assign({}, filters, patch)
    changeUrl(filterUrl(location.href, next), null)
    setFilters(next)
    setView('catalog')
  }
  function titleUrl (id) {
    var url = new URL(location.href)
    if (id) url.searchParams.set('titulo', id)
    else url.searchParams.delete('titulo')
    return url.href
  }
  function openMedia (item, episode) {
    setMedia(Object.assign({}, item, episode ? { episode: episode } : {}))
    changeUrl(titleUrl(item.id), { drawer: true })
  }
  function closeMedia () {
    setMedia(null)
    if (!new URL(location.href).searchParams.get('titulo')) return
    if (history.state && history.state.drawer) history.back() // Back and ✕ leave the same history
    else changeUrl(titleUrl(''), null, true)
  }
  function loadTitle (id, episode, fallback) {
    var loaded = items.filter(function (it) { return it.id === id && it.type })[0]
    if (loaded) { setMedia(Object.assign({}, loaded, episode ? { episode: episode } : {})); return }
    api('/api/media/' + enc(id)).then(function (data) {
      if (new URL(location.href).searchParams.get('titulo') === id || episode) setMedia(Object.assign({}, data.item, episode ? { episode: episode } : {}))
    }).catch(function (error) {
      if (new URL(location.href).searchParams.get('titulo') !== id) return
      if (fallback) { changeUrl(titleUrl(''), null, true); setTorrent(fallback) }
      else setAccountStatus(error.message)
    })
  }
  function openFavorite (item) {
    if (/^tt\d{5,12}$/.test(item.id)) { openMedia(item); return }
    if (titles !== null && item.imdb) { changeUrl(titleUrl(item.imdb), { drawer: true }); loadTitle(item.imdb, null, item) }
    else setTorrent(item)
  }
  function clearFilters () {
    setDraft('')
    changeFilters(readFilters(location.href.split(/[?#]/)[0]))
    document.querySelector('#q').focus()
  }
  useEffect(function () {
    function restore () {
      var next = readFilters(location.href), title = new URL(location.href).searchParams.get('titulo')
      setDraft(next.query)
      setFilters(next)
      setView('catalog')
      if (!title) setMedia(null)
      else if (!mediaRef.current || mediaRef.current.id !== title) loadTitle(title)
    }
    var title = new URL(location.href).searchParams.get('titulo')
    if (/^tt\d{5,12}$/.test(title || '') && apiBase) loadTitle(title)
    window.addEventListener('popstate', restore)
    return function () { window.removeEventListener('popstate', restore) }
  }, [])
  useEffect(function () {
    if (draft.trim() === filters.query) return
    searchTimer.current = setTimeout(function () { changeFilters({ query: draft.trim() }) }, 250)
    return function () { clearTimeout(searchTimer.current) }
  }, [draft, filters])
  useEffect(function () {
    if (view !== 'catalog') return
    var active = true
    setMetadata(null)
    setItems([])
    setNext(null)
    setMore('')
    setSearchStatus('Cargando…')
    var custom = sources.filter(function (s) { return s.id === source })[0]
    var search = remember([source, searchType, searchLang, searchSeeds, query].join('|'), function () {
      return source === 'imdb' ? api(mediaPath(searchType, query, 1)) :
        searchTorrents({ source: source, custom: custom, proxy: apiBase && apiBase + '/api/rarbg', type: searchType, lang: searchLang, languages: languages, minSeeds: searchSeeds, query: query, includeUnknown: true })
    })
    search.then(function (results) {
      if (!active) return
      if (source === 'imdb') { setNext(results.next); results = results.items }
      setItems(results)
      setSearchStatus('')
      if (results.length) catalogMetadata(results, imdb).then(function (data) { if (active) setMetadata(data) })
    }).catch(function () {
      if (!active) return
      if (source === 'imdb') { setSource('rarbg'); return } // static browsing remains available without the media API
      setSearchStatus('No se pudo cargar la fuente. Prueba con otra o revisa la conexión.')
    })
    return function () { active = false }
  }, [source, searchType, searchLang, searchSeeds, query, view, retry]) // sources/languages only matter when source/lang change
  useEffect(function () {
    var active = true
    setFeatured([])
    if (imdb && view === 'catalog' && !query) remember('featured|' + searchType, function () { return api(featuredPath(searchType)) }).then(function (data) {
      if (active) setFeatured(data.items.slice(0, 20))
    }).catch(function () {}) // optional row: the catalog works without it
    return function () { active = false }
  }, [imdb, searchType, query, view])
  useEffect(function () { // after the new cards render, keep the remote on them instead of the moved button
    if (!focusAt.current || (metadata && metadata.length < items.length)) return
    var index = catalogPage(items, metadata, filters, imdb).items.findIndex(function (item) { return focusAt.current.includes(item.id) })
    var card = document.querySelectorAll('#grid .card')[index]
    focusAt.current = null
    if (card) card.focus()
    else if (!next) (document.querySelector('#grid .clear-filters') || document.querySelector('#q')).focus()
  }, [items, metadata])
  function loadMore () {
    var key = searchKey.current, page = next
    if (more === 'Cargando…') return // the button stays enabled so it keeps the focus while loading
    setMore('Cargando…')
    remember(key + '|' + page, function () { return api(mediaPath(searchType, query, page)) }).then(function (data) {
      if (key !== searchKey.current) return
      var known = {}
      items.forEach(function (it) { known[it.id] = true })
      var added = data.items.filter(function (it) { return !known[it.id] })
      if (document.activeElement && document.activeElement.id === 'more') focusAt.current = added.map(function (item) { return item.id })
      setItems(function (current) { return current.concat(added) })
      setNext(data.next)
      setMore('')
      if (metadata) catalogMetadata(added, true).then(function (rows) { setMetadata(function (current) { return current && current.concat(rows) }) })
    }).catch(function (error) { if (key === searchKey.current) setMore(error.message) })
  }

  function selectProfile (id) {
    var version = ++profileReq.current
    setProfileId(id)
    setLists(null)
    setTitles(null)
    setFavoriteStatus('')
    setProgress([])
    setProgressReady(false)
    rememberedProfile(id)
    if (id) api('/api/profiles/' + enc(id) + '/progress').then(function (data) {
      if (version !== profileReq.current) return
      setProgress(data.progress)
      try { // remembers whether to reserve Continuar viendo (skeleton) on the next load, so an empty profile never shifts the page
        if (continueItems(data.progress, null).length) localStorage.setItem('tv-center-continue:' + id, '1')
        else localStorage.removeItem('tv-center-continue:' + id)
      } catch (_) {}
    }).catch(function () {}).then(function () { // optional: older Workers have no progress route
      if (version === profileReq.current) setProgressReady(true)
    })
    if (!id) { setAccountStatus('Crea un usuario para guardar tus listas.'); return Promise.resolve() }
    loadTitles(id, version).catch(function () {})
    setAccountStatus('Cargando listas…')
    return api('/api/profiles/' + enc(id) + '/lists').then(function (data) {
      if (version !== profileReq.current) return
      setLists(data.lists)
      setAccountStatus('')
    }).catch(function (error) {
      if (version === profileReq.current) setAccountStatus(error.message)
    })
  }
  function loadTitles (id, version) {
    setFavoriteStatus('')
    return api('/api/profiles/' + enc(id) + '/titles').then(function (data) {
      if (!Array.isArray(data.items)) throw new Error('Mi lista por título no está disponible en este servidor.')
      if (version === profileReq.current) setTitles(data.items)
    }).catch(function (error) {
      if (version === profileReq.current) setFavoriteStatus(error.status === 404 || error.status === 405 ? 'Mi lista por título no está disponible en este servidor.' : error.message)
      throw error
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
    function openLogin () { setLoginOpen(true) }
    window.addEventListener('tv-center-login', openLogin)
    return function () { window.removeEventListener('tv-center-login', openLogin) }
  }, [])
  useEffect(function () {
    if (apiBase) api('/api/sources').then(function (data) { setSources(data.sources) }).catch(function () {})
    if (apiBase) api('/api/languages').then(function (data) {
      if (!data.languages || typeof data.languages !== 'object') return
      setLanguages(data.languages)
    }).catch(function () {})
    if (apiBase) loadProfiles().catch(function () {})
    else setAccountStatus('Listas no disponibles: falta configurar la URL del backend.')
  }, [])
  function toggleList (name, item = torrent) {
    if (!lists || !item || listLock.current) return Promise.resolve('')
    var id = profileId, version = profileReq.current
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

  function restoreTitle (item, saved, releases, version) {
    if (version !== profileReq.current || listLock.current) return
    var id = profileId, error = ''
    listLock.current = true
    setListBusy(true)
    var requests = releases.map(function (entry) {
      return api('/api/profiles/' + enc(id) + '/lists/favorites/' + enc(entry.id), 'PUT', entry).then(function () {
        if (version === profileReq.current) setLists(function (current) { return version === profileReq.current && current ? Object.assign({}, current, { favorites: [entry].concat(current.favorites.filter(function (it) { return it.id !== entry.id })) }) : current })
      })
    })
    if (saved) requests.push(api('/api/profiles/' + enc(id) + '/titles/' + enc(item.id), 'PUT').then(function (data) {
      if (!data.item || data.item.id !== item.id) throw new Error('No se pudo recuperar el título guardado.')
      if (version === profileReq.current) setTitles(function (current) { return version === profileReq.current && current ? [data.item].concat(current.filter(function (it) { return it.id !== item.id })) : current })
    }))
    return Promise.all(requests.map(function (request) { return request.catch(function (failure) { error = failure.message }) })).then(function () {
      listLock.current = false; setListBusy(false)
      if (version !== profileReq.current) return
      showToast(error || 'Restaurado en Mi lista', error ? function () { restoreTitle(item, saved, releases, version) } : null)
    })
  }
  function toggleTitle (item) {
    if (titles === null || !lists || listLock.current) return Promise.resolve('')
    var id = profileId, version = profileReq.current
    var saved = titles.find(function (it) { return it.id === item.id })
    var releases = lists.favorites.filter(function (it) { return it.imdb === item.id }), removing = !!saved || releases.length > 0
    listLock.current = true
    setListBusy(true)
    return api('/api/profiles/' + enc(id) + '/titles/' + enc(item.id), removing ? 'DELETE' : 'PUT').then(function (data) {
      if (version !== profileReq.current) return ''
      if (!removing && (!data.item || data.item.id !== item.id)) throw new Error('No se pudo recuperar el título guardado.')
      setTitles(function (current) { return version === profileReq.current && current ? (removing ? [] : [data.item]).concat(current.filter(function (it) { return it.id !== item.id })) : current })
      if (removing) setLists(function (current) { return version === profileReq.current && current ? Object.assign({}, current, { favorites: current.favorites.filter(function (it) { return it.imdb !== item.id }) }) : current })
      var message = removing ? 'Quitado de Mi lista' : 'Añadido a Mi lista'
      showToast(message, function () {
        if (version !== profileReq.current) return
        if (removing) restoreTitle(item, saved, releases, version)
        else latest.current.toggleTitle(item).catch(function (error) { showToast(error.message) })
      })
      return message
    }).catch(function (error) { if (version === profileReq.current) throw error; return '' }).then(function (message) {
      listLock.current = false; setListBusy(false)
      return message
    }, function (error) { listLock.current = false; setListBusy(false); throw error })
  }
  latest.current = { toggleList: toggleList, toggleTitle: toggleTitle, saveProgress: saveProgress, view: view, server: server }
  var toastText = { favorites: ['Añadido a Mi lista', 'Quitado de Mi lista'], downloaded: ['Marcado como visto', 'Quitada la marca de visto'], wishlist: ['Añadido a la lista de deseos', 'Quitado de la lista de deseos'] }
  function showToast (message, undo) { setToast({ message: message, undo: undo }) }
  function toggleWithToast (name, item) {
    var hash = String(item.id).toLowerCase()
    var removing = !!lists && lists[name].some(function (it) { return it.id.toLowerCase() === hash })
    return toggleList(name, item).then(function (message) {
      if (!message) return message
      showToast(toastText[name][removing ? 1 : 0], function () {
        latest.current.toggleList(name, item).catch(function (error) { showToast(error.message) })
      })
      return toastText[name][removing ? 1 : 0]
    })
  }
  function wikiOf (key) { return (languages[key] || {}).wiki || 'en' }
  function progressOf (id, file) {
    id = String(id).toLowerCase()
    return progress.filter(function (p) { return p.id === id && (file === undefined || p.file === file) })[0]
  }
  function playerImdb () { return player.target && (player.target.item && player.target.item.imdb || player.series && player.series.item.id) }
  function saveProgress (target, position, duration, settings) {
    var id = profileId, version = profileReq.current, imdb = playerImdb()
    if (!id) return
    if (!/^tt\d{5,12}$/.test(imdb || '')) imdb = (progressOf(target.hash, target.file) || {}).imdb || undefined // the API rejects other values
    var entry = { id: target.hash, file: target.file, path: target.path, position: position, duration: duration, finished: position >= duration * 0.9, updatedAt: new Date().toISOString(), imdb: imdb, settings: settings }
    setProgress(function (list) {
      if (version !== profileReq.current) return list
      return [entry].concat(list.filter(function (p) { return p.id !== entry.id || p.file !== entry.file }))
    })
    api('/api/profiles/' + enc(id) + '/progress/' + target.hash + '/' + target.file, 'PUT', { path: target.path, position: position, duration: duration, imdb: imdb, settings: settings }).catch(function () {})
    var seen = lists && lists.downloaded.some(function (it) { return it.id.toLowerCase() === entry.id })
    var episode = parseReleaseName(entry.path).episode // a finished episode leads to the next one, not to Visto for the whole torrent
    if (entry.finished && lists && !seen && !episode) toggleList('downloaded', target.item || progressItem(entry, lists)).catch(function () {}) // over 90 % marks it Visto
  }
  function playSource (source, episode, single, key, series) { // rejects with a Spanish message for the caller to show; key: audio language
    return torrRequest(server, 'add', source).then(function (result) {
      setDownload(Object.assign({}, result, { autoplay: { episode: episode || null, item: source, single: !!single, audio: audioTrack(source, key || lang, switchesAudio() ? canPlay : null), series: series } }))
    })
  }
  function playEpisode (series, episode, active) {
    var base = server
    return Promise.all([
      remember('sources|' + series.item.id, function () { return api('/api/media/' + enc(series.item.id) + '/torrents') }),
      convertsAudio(base)
    ]).then(function (results) {
      if (!active()) return
      var switches = switchesAudio(), converts = results[1]
      var playable = results[0].items.filter(function (it) { return videoPlayable(it, canPlay) && (converts || audioPlayable(it, canPlay, switches)) })
      var rows = rankSources(playable, { lang: 'all', canPlay: switches && !converts ? canPlay : null, languages: languages, quality: '', minSeeds: minSeeds, type: 'series', files: inspectedFiles, season: episode.season, episode: episode.episode }).rows
      var best = bestSource(rows, series.lang, series.quality, minSeeds, converts || switches)
      if (!best) throw new Error('No hay una fuente adecuada para T' + episode.season + ' · E' + episode.episode + ' con el idioma y la calidad elegidos. Puedes elegir otro episodio desde la ficha.')
      return torrRequest(base, 'add', best.item).then(function (result) {
        if (!active()) return
        setPlayer(null)
        setDownload(Object.assign({}, result, { autoplay: { episode: episode, item: best.item, single: true,
          audio: audioTrack(best.item, series.lang, switches ? canPlay : null), series: Object.assign({}, series, { episode: episode }) } }))
      })
    })
  }
  function playNext () {
    var current = player, profile = profileReq.current
    return playEpisode(current.series, nextEpisode(current.series.videos, current.series.episode), function () { return playerRef.current === current && profile === profileReq.current })
  }
  function resumeProgress (entry) {
    var p = entry.progress, version = ++resumeReq.current, profile = profileReq.current, href = location.href, base = server
    function active () { return version === resumeReq.current && profile === profileReq.current && !playerRef.current && latest.current.view === 'catalog' && latest.current.server === base && location.href === href }
    var series = entry.series && Object.assign({}, entry.series, { lang: entry.series.lang || lang })
    if (p.finished && !entry.next && entry.item.imdb) {
      changeUrl(titleUrl(entry.item.imdb), { drawer: true })
      loadTitle(entry.item.imdb)
      return
    }
    setAccountStatus('Preparando vídeo…')
    var prepare = entry.next ? playEpisode(series, entry.next, active) : torrRequest(server, 'add', entry.item).then(function (result) {
      if (!active()) return
      if (p.finished) { setDownload(result); return }
      var playing = { url: torrentStream(server, p.id, p.file), start: Math.max(0, p.position - 5), target: { hash: p.id, file: p.file, path: p.path, item: entry.item }, subtitles: { base: server, hash: p.id, file: p.file }, series: series, settings: p.settings }
      setPlayer(playing)
      if (!series && entry.item.imdb) catalogMatch({ id: entry.item.imdb, title: entry.title, type: 'series' }, true).then(function (meta) {
        var context = seriesContext(entry.item, p, meta)
        if (context) setPlayer(function (current) {
          return current === playing && profile === profileReq.current ? Object.assign({}, current, { series: Object.assign({}, context, { lang: context.lang || lang }) }) : current
        })
      })
    })
    prepare.then(function () {
      if (version !== resumeReq.current || profile !== profileReq.current) return
      setAccountStatus('')
    }).catch(function (error) { if (version === resumeReq.current && profile === profileReq.current) setAccountStatus(error.message) })
  }
  function removeProgress (entry) {
    var id = profileId, version = profileReq.current, p = entry.progress
    // a "Siguiente" card comes from finished episodes: drop them all, or an earlier one would suggest a next episode again
    var gone = p.finished ? progress.filter(function (it) { return it.id === p.id && it.finished }) : [p]
    return Promise.all(gone.map(function (it) {
      return api('/api/profiles/' + enc(id) + '/progress/' + it.id + '/' + it.file, 'DELETE')
    })).then(function () {
      if (version === profileReq.current) setProgress(function (list) { return list.filter(function (it) { return gone.indexOf(it) === -1 }) })
    })
  }

  useEffect(function () {
    function onKey (event) {
      remoteKey(event, function (id) {
        if (id === 'selectdlg') document.querySelector('#selectcancel').click()
        else if (id === 'ldlg') setLoginOpen(false)
        else if (id === 'xdlg') setExitOpen(false)
        else if (id === 'vdlg') setPlayer(null)
        else if (id === 'pdlg') setProfileOpen(false)
        else if (id === 'sdlg') setSourcesOpen(false)
        else if (id === 'fsheet') setSheet(false)
        else if (id === 'hpanel') { setPanel(''); setResume(null) }
        else if (id === 'mdlg') closeMedia()
        else { setTorrent(null); setDownload(null) }
      }, typeof tizen !== 'undefined' ? function () { setExitOpen(true) } : null)
    }
    if (document.documentElement.classList.contains('tv') && document.activeElement === document.body) document.querySelector('#q').focus()
    document.addEventListener('keydown', onKey)
    document.addEventListener('submit', validateInputs, true)
    return function () {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('submit', validateInputs, true)
    }
  }, [])

  var page = catalogPage(items, metadata, filters, imdb)
  var inspectedFiles = {}
  Object.keys(inspections).forEach(function (hash) {
    if (inspections[hash].server === server && inspections[hash].expires > Date.now()) inspectedFiles[hash] = inspections[hash].files
  })
  var filtered = type !== 'all' || filters.genre || filters.lang || filters.quality || filters.order || query
  var pending = filters.genre && !metadata && items.length
  var unverified = view === 'catalog' && !imdb ? page.items.filter(function (item) { return evaluateSource(item, { lang: lang, files: inspectedFiles[item.id] }).state === 'unknown' }) : []
  var displayLists = lists && Object.assign({}, lists, { favorites: favoriteItems(titles, lists.favorites) })
  var visible = view === 'catalog' ? page.items.filter(function (item) { return imdb || evaluateSource(item, { lang: lang, files: inspectedFiles[item.id] }).state === 'candidate' }) : displayLists && displayLists[view] ? displayLists[view] : []
  var gridStatus = pending ? 'Cargando géneros…' : searchStatus
  if (view !== 'catalog') gridStatus = lists ? 'Esta lista está vacía' : 'Selecciona un usuario y espera a que se carguen sus listas.'
  var profile = (profiles || []).find(function (p) { return p.id === profileId })
  var hadContinue = false
  try { hadContinue = !!profileId && localStorage.getItem('tv-center-continue:' + profileId) === '1' } catch (_) {}
  var count = visible.length + ' ' + (visible.length === 1 ? 'título' : 'títulos')
  var loading = view === 'catalog' && (searchStatus === 'Cargando…' || !!pending), failed = view === 'catalog' && !loading && !!searchStatus
  var skeletons = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (n) {
    return <article key={n} className="title-card skeleton" aria-hidden="true"><span className="card"><span className="poster-loading" /></span><div className="title-info"><div><strong>&nbsp;</strong><small>&nbsp;</small></div></div></article>
  })
  function openDownload (result) {
    setTorrent(null)
    setMedia(null)
    changeUrl(titleUrl(''), null, true) // leaving the catalog: no drawer to come back to
    setPlayer(null)
    setView('downloads')
    setDownload(result)
  }
  function closePanel () { setPanel(''); setResume(null) }
  var continuing = view === 'catalog' && !query && profileId ? continueItems(progress, lists, continueMetadata) : []
  return <>
    <AppHeader view={view} type={searchType} typeSupported={typeSupported} lists={displayLists}
      onCatalog={function (value) { changeFilters({ type: value }) }} onList={setView}
      profile={profile} panel={panel} onPanel={setPanel} onPlay={function () { setPlayer({ url: '' }) }}>
      <Input id="q" type="search" placeholder={source === 'imdb' ? 'Buscar títulos…' : 'Buscar fuentes…'}
        maxLength={imdb ? 200 : undefined} value={draft} onChange={function (e) {
          setDraft(e.target.value)
          setView('catalog')
        }} onKeyDown={function (e) {
          if ((e.key === 'Escape' || e.keyCode === 10009) && draft) { e.preventDefault(); e.stopPropagation(); setDraft(''); changeFilters({ query: '' }) }
          if (e.key === 'Enter' || e.keyCode === 13) { clearTimeout(searchTimer.current); changeFilters({ query: draft.trim() }) }
        }} />
    </AppHeader>
    {panel === 'settings' && <HeaderPanel title="Ajustes y fuentes" initial="#view" trigger="#settings" onClose={closePanel}>
      <label>Ver <Select id="view" aria-label="Catálogo o listas" value={view} onChange={function (e) { setView(e.target.value); closePanel() }}>
        <option value="catalog">Catálogo</option>
        <option value="downloads">Descargas</option>
        {Object.keys(listNames).map(function (name) { return <option key={name} value={name} disabled={!lists}>{listNames[name] + (displayLists ? ' (' + displayLists[name].length + ')' : '')}</option> })}
      </Select></label>
      <label>Fuente <Select id="source" aria-label="Fuente de datos" value={source} onChange={function (e) { setSource(e.target.value) }}>
        <option value="imdb" disabled={!apiBase}>IMDb</option>
        <option value="rarbg">The RarBg</option><option value="ybt">YourBittorrent</option><option value="csv">torrents-csv</option>
        {sources.map(function (s) { return <option key={s.id} value={s.id}>{s.name}</option> })}
      </Select></label>
      <label>Ocultar fuentes con menos de <Select id="seeds" aria-label="Seeds mínimos" value={minSeeds} onChange={function (e) { setMinSeeds(+e.target.value) }}>
        {[0, 1, 5, 10, 25, 50, 100].map(function (n) { return <option key={n} value={n}>{n}</option> })}
      </Select> seeds</label>
      <Button id="sopen" onClick={function () { setSourcesOpen(true) }}>Fuentes</Button>
      <p>Perfiles compartidos entre dispositivos y redes · Visto se marca manualmente.</p>
    </HeaderPanel>}
    {panel === 'profile' && <HeaderPanel title="Perfiles" initial="#hpanel button" trigger="#profile" onClose={closePanel}>
      <Button variant="ghost" aria-pressed={!profileId} onClick={function () { selectProfile(''); closePanel() }}>Sin perfil</Button>
      {(profiles || []).map(function (p) {
        return <Button key={p.id} variant="ghost" aria-pressed={p.id === profileId}
          onClick={function () { selectProfile(p.id); closePanel() }}>{p.name} <small>{p.id.slice(0, 8)}</small></Button>
      })}
      <Button id="pnew" disabled={!profileError && profiles === null} onClick={function () {
        if (profileError) loadProfiles().catch(function () {})
        else setProfileOpen(true)
      }}>{profileError ? 'Reintentar usuarios' : 'Nuevo usuario'}</Button>
      {accountStatus && <p role="status">{accountStatus}</p>}
    </HeaderPanel>}
    {resume && <HeaderPanel title={resume.title} initial="#hpanel button" trigger="#continue .card" onClose={closePanel}>
      <Button onClick={function () {
        var item = resume.item, episode = resume.next || (resume.series && resume.series.episode)
        closePanel()
        if (item.imdb) { changeUrl(titleUrl(item.imdb), { drawer: true }); loadTitle(item.imdb, episode) } else setTorrent(item)
      }}>Ver ficha</Button>
      <Button onClick={function () {
        var removed = resume.progress
        removeProgress(resume).then(function () {
          showToast('Quitado de Continuar viendo', removed.finished ? null : function () {
            latest.current.saveProgress({ hash: removed.id, file: removed.file, path: removed.path }, removed.position, removed.duration)
          })
          closePanel()
          requestAnimationFrame(function () { (document.querySelector('#continue .card') || document.querySelector('#q')).focus() }) // the removed card took the focus target with it
        }).catch(function (error) { setAccountStatus(error.message); closePanel() })
      }}>Quitar de Continuar viendo</Button>
    </HeaderPanel>}
    {(continuing.length > 0 || (view === 'catalog' && !query && profileId && !progressReady && hadContinue)) &&
      <ContinueWatching entries={progressReady ? continuing : null} wiki={wikiOf(lang)} onPlay={resumeProgress} onOptions={setResume} />}
    {featured.length > 0 && imdb && view === 'catalog' && !query && <Featured items={featured} lists={lists} onOpen={function (it) { openMedia(it) }}
      onSeen={lists && function (item, saved) {
        if (listLock.current) return
        if (!saved) { openMedia({ ...item, markingSeen: true }); return }
        setAccountStatus('')
        toggleWithToast('downloaded', saved).catch(function (error) { setAccountStatus(error.message) })
      }} />}
    {view === 'catalog' && <FilterBar filters={filters} type={searchType} typeSupported={typeSupported}
      genres={page.genres} lang={lang} languages={languages} imdb={imdb} onChange={changeFilters} onSheet={function () { setSheet(true) }} />}
    {view === 'catalog' && imdb && <p id="catalog-scope" className="container filter-scope">Género y orden se aplican a los títulos cargados.</p>}
    {sheet && view === 'catalog' && <FilterSheet filters={filters} genres={page.genres} lang={lang} languages={languages} imdb={imdb}
      onChange={changeFilters} onClose={function () { setSheet(false) }} />}
    <p className="container" id="account-status" role="status" aria-live="polite">{accountStatus}</p>
    {view === 'catalog' && <div className="container catalog-count">
      <h2>Catálogo{gridStatus ? '' : ' · ' + count}</h2>
      {filtered && visible.length > 0 && <Button className="clear-filters" variant="ghost" onClick={clearFilters}>Limpiar filtros</Button>}
    </div>}
    <p className="sr-only" role="status" aria-live="polite">{view === 'catalog' && !gridStatus ? count : ''}</p>
    {view === 'downloads' ? <Downloads key={removed} base={server} onServer={function (value) { setServer(value); setDownload(null) }} onOpen={function (item) { setDownload(Object.assign({}, item, { autoplay: { single: true } })) }} /> : <main id="grid" className="container" aria-busy={loading}>{loading ? skeletons : failed ? <div className="empty-catalog" role="alert">
      <h2>No se pudo cargar el catálogo</h2>
      <p>{searchStatus}</p>
      <Button className="clear-filters" onClick={function () { setRetry(retry + 1) }}>Reintentar</Button>
    </div> : visible.length ? visible.map(function (item, index) {
      var mediaItem = view === 'catalog' && imdb || view === 'favorites' && /^tt\d{5,12}$/.test(item.id)
      var saved = lists && lists.downloaded.find(function (entry) {
        return mediaItem ? entry.imdb === item.id : entry.id.toLowerCase() === item.id.toLowerCase()
      })
      return <TitleCard key={item.id} item={item} imdb={mediaItem} wiki={wikiOf(lang)} priority={index < 6}
        onOpen={view === 'favorites' ? openFavorite : mediaItem ? function (it) { openMedia(it) } : setTorrent} progress={!mediaItem && progressOf(item.id)}
        badges={mediaItem ? badges[item.id] || {} : releaseBadges([item])} seen={!!saved}
        onSeen={lists && function () {
          if (listLock.current) return
          if (mediaItem && !saved) { openMedia({ ...item, markingSeen: true }); return }
          setAccountStatus('')
          toggleWithToast('downloaded', saved || item).catch(function (error) { setAccountStatus(error.message) })
        }} />
    }) : gridStatus || <div className="empty-catalog">
      <h2>{lang !== 'all' && !imdb ? 'No hay fuentes que acrediten el idioma seleccionado' : 'Sin resultados'}</h2>
      <p>Prueba con otro término o quita algún filtro.</p>
      <Button className="clear-filters" onClick={clearFilters}>Limpiar filtros</Button>
    </div>}
    {!loading && !failed && view === 'catalog' && imdb && next && <div className="load-more">
      <Button id="more" aria-busy={more === 'Cargando…'} onClick={loadMore}>{more === 'Cargando…' ? 'Cargando…' : 'Cargar más'}</Button>
      {more && more !== 'Cargando…' && <p role="alert">{more}</p>}
    </div>}</main>}
    {unverified.length > 0 && <details className="container"><summary>Revisar fuentes sin verificar ({unverified.length})</summary>{unverified.map(function (item) { return <Button key={item.id} onClick={function () { setTorrent(item) }}>{item.title}</Button> })}</details>}
    {loginOpen && <LoginDialog onClose={function () { setLoginOpen(false) }} />}
    {exitOpen && <ExitDialog onClose={function () { setExitOpen(false) }} />}
    <Toast toast={toast} onClose={function () { setToast(null) }} />
    <BottomNav view={view} type={searchType} lists={displayLists} onCatalog={function (value) { changeFilters({ type: value }) }} onList={setView}
      onPlay={function () { setPlayer({ url: '' }) }} />
    {view === 'catalog' && source === 'imdb' && <Credits />}
    {media && <TitleDrawer key={media.id + (media.episode ? ':' + media.episode.season + ':' + media.episode.episode : '')} item={media} onReleases={rememberBadges}
      favorite={!!(titles && titles.some(function (it) { return it.id === media.id }) || lists && lists.favorites.some(function (it) { return it.imdb === media.id }))}
      favoritesReady={titles !== null} favoriteStatus={favoriteStatus} onRetryFavorites={function () { loadTitles(profileId, profileReq.current).catch(function () {}) }}
      lang={lang} languages={languages} quality={filters.quality} minSeeds={minSeeds} lists={lists} busy={listBusy} progress={progress} files={inspectedFiles}
      server={server} onPlay={function (item, episode, key, series) {
        var release = parseReleaseName(item.title) // plays directly: the drawer already chose the source by language evidence
        return playSource(item, episode || (release.episode ? { season: release.season, episode: release.episode } : null), true, key, series)
      }} onToggle={function (name, entry) { return name === 'favorites' ? toggleTitle(entry) : toggleWithToast(name, entry) }} onSelect={function (item, episode) { setTorrent(Object.assign({}, item, { selectionEpisode: episode })) }} onClose={closeMedia} />}
    {torrent && <TorrentDialog key={torrent.id} item={torrent} server={server} lang={lang} episode={torrent.selectionEpisode} files={inspectedFiles[torrent.id]} lists={lists} busy={listBusy} onInspected={function (data) {
      setInspections(function (current) {
        if (current[data.hash] && current[data.hash].server === server && current[data.hash].files === data.files) return current
        return { ...current, [data.hash]: { server: server, files: data.files, expires: Date.now() + 600000 } }
      })
    }} onToggle={function (name) { return toggleWithToast(name, torrent) }} onPlay={function (item) {
      var release = parseReleaseName(item.title)
      return playSource(item, item.selectionEpisode || (release.episode ? { season: release.season, episode: release.episode } : null), true).then(function () { setTorrent(null) })
    }} onDownload={function (item) {
      return torrRequest(server, 'add', item).then(openDownload)
    }} onClose={function () { setTorrent(null) }} />}
    {download && <DownloadDialog key={server + download.hash} base={server} item={download} progress={function (file) { return progressOf(download.hash, file) }} onPlay={function (url, file) {
      var hash = download.hash.toLowerCase(), saved = progressOf(hash, file.id)
      var series = download.autoplay && download.autoplay.series
      if (series && !pickVideo([file], series.episode, true)) series = null // a manually chosen different file must not offer the requested episode's successor
      setPlayer({ url: url, start: saved && !saved.finished ? Math.max(0, saved.position - 5) : 0, target: { hash: hash, file: file.id, path: file.path, item: download.autoplay && download.autoplay.item }, subtitles: { base: server, hash: hash, file: file.id }, audio: download.autoplay && download.autoplay.audio, series: series, settings: saved && saved.settings })
      if (download.autoplay) setDownload(null) // autoplay found the file: the picker is not needed behind the player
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
    {player && <PlayerDialog key={player.url} server={server} onDownload={openDownload} initialUrl={player.url} start={player.start} subtitles={player.subtitles} settings={player.settings} audio={player.audio || 0} audioTracks={player.target && player.target.item && player.target.item.probe && player.target.item.probe.audio}
      subtitleTitle={player.target && { imdb: playerImdb(), path: player.target.path }}
      direct={!!player.target}
      nextEpisode={player.series && nextEpisode(player.series.videos, player.series.episode)} onNext={playNext}
      onProgress={player.target && function (position, duration, settings) { saveProgress(player.target, position, duration, settings) }} onClose={function () { setPlayer(null) }} />}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
