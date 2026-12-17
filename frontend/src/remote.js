export function remoteKey (e, closeDialog, requestExit) {
  if (e.defaultPrevented) return
  var $ = function (selector) { return document.querySelector(selector) }
  var key = { 13: 'Enter', 27: 'Escape', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 10009: 'Escape', 10252: 'MediaPlayPause' }[e.keyCode] || e.key
  var dialog = $('#selectdlg') || $('#xdlg') || $('#vdlg') || $('#pdlg') || $('#sdlg') || $('#tdlg') || $('#mdlg') || $('#fsheet') || $('#hpanel')
  if (!dialog && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (key === 'k' || key === 'K')) {
    e.preventDefault()
    $('#q').focus()
    return
  }
  if (key === 'Escape') {
    var fullscreen = $('#vfullscreen')
    if (dialog && dialog.id === 'vdlg' && fullscreen && fullscreen.getAttribute('aria-pressed') === 'true') { fullscreen.click(); fullscreen.focus(); e.preventDefault() }
    else if (dialog) { closeDialog(dialog.id); e.preventDefault() }
    else if (requestExit) { e.preventDefault(); requestExit() }
    return
  }
  if (key === 'MediaPlayPause' && $('#vpause')) { e.preventDefault(); $('#vpause').click(); return }
  var a = document.activeElement
  if (dialog) {
    var controls = Array.prototype.slice.call(dialog.querySelectorAll('button:not(:disabled), input, select:not(:disabled), a[href], video, summary')).filter(function (el) { return el.offsetWidth !== 0 })
    var index = controls.indexOf(a), step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[key]
    if (a.tagName === 'INPUT' && !a.readOnly && (key === 'ArrowLeft' || key === 'ArrowRight')) return
    if (a.tagName === 'SELECT' && key !== 'Tab' && key !== 'ArrowLeft' && key !== 'ArrowRight') return
    if (a.tagName === 'VIDEO' && !a.controls && key === 'Enter' && $('#vpause')) { e.preventDefault(); $('#vpause').click(); return }
    if (a.tagName === 'VIDEO' && a.controls !== false && key !== 'Tab' && key !== 'ArrowUp' && key !== 'ArrowDown') return
    if (key === 'Tab') step = e.shiftKey ? -1 : 1
    if (step && controls.length) { e.preventDefault(); controls[(index + step + controls.length) % controls.length].focus() }
    return
  }
  if (a.classList.contains('card-options')) {
    var card = a.closest('article').querySelector('.card')
    if (key === 'ArrowLeft') { e.preventDefault(); card.focus(); return }
    if (/^Arrow/.test(key)) a = card
  } else if (key === 'ArrowRight' && a.classList.contains('card')) {
    var options = a.parentElement.querySelector('.card-options:not(:disabled)')
    if (options) { e.preventDefault(); options.focus(); return }
  }
  if (key === 'Enter' && a.classList.contains('card')) { e.preventDefault(); a.click(); return }
  if (!a.classList.contains('card')) {
    if (a.tagName === 'BODY' || a.tagName === 'HTML') {
      if (/^Arrow|^Enter$/.test(key)) { e.preventDefault(); $('#q').focus() }
      return
    }
    if (key === 'ArrowDown' && a.id === 'q') { var f = $('.card'); if (f) { f.focus(); e.preventDefault(); return } }
    if (a.tagName === 'INPUT' && (key === 'ArrowLeft' || key === 'ArrowRight') && !a.readOnly) return
    if (a.tagName === 'SELECT' && key !== 'ArrowLeft' && key !== 'ArrowRight') return
    var header = Array.prototype.slice.call(document.querySelectorAll('header a, header button:not(:disabled), header input, #filters button:not(:disabled), #filters select:not(:disabled), .clear-filters, #downloads-config input, #downloads-config button:not(:disabled), main ~ details summary, main ~ details[open] button')).filter(function (el) { return el.offsetWidth !== 0 }) // CSS-hidden controls (e.g. .filters-button on TV) would swallow focus
    var position = header.indexOf(a), move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[key]
    if (position !== -1 && move) { e.preventDefault(); header[(position + move + header.length) % header.length].focus() }
    return
  }
  var section = a.closest('#continue') || $('#grid') // Continuar viendo has its own columns above the grid
  var cards = Array.prototype.slice.call(section.querySelectorAll('.card')), i = cards.indexOf(a)
  var cols = getComputedStyle(section).gridTemplateColumns.split(' ').length
  var n = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - cols, ArrowDown: i + cols }[key]
  if (n === undefined) return
  e.preventDefault()
  var other = section.id === 'continue' ? $('#grid .card') : $('#continue .card')
  if (n < 0) return (section.id === 'grid' && key === 'ArrowUp' && other || $('#q')).focus()
  if (cards[n]) cards[n].focus()
  else if (section.id === 'continue' && key === 'ArrowDown' && other) other.focus()
}

// Read-only TV navigation must not bypass required-field validation on submit.
export function validateInputs (event) {
  var empty = Array.prototype.find.call(event.target.querySelectorAll('input[data-tv-input][required]'), function (input) { return !input.value })
  if (!empty) return
  event.preventDefault()
  event.stopPropagation()
  empty.click()
  empty.focus()
  empty.reportValidity()
}
