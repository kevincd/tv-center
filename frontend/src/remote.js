function moveFocus (key, active, controls) {
  var horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
  var backwards = key === 'ArrowLeft' || key === 'ArrowUp'
  var rect = active.getBoundingClientRect(), target, best = Infinity, alignment = Infinity
  controls.forEach(function (el) {
    if (el === active || el.disabled || el.tabIndex < 0 || !el.offsetWidth || !el.offsetHeight) return
    var next = el.getBoundingClientRect()
    var gap = horizontal
      ? (backwards ? rect.left - next.right : next.left - rect.right)
      : (backwards ? rect.top - next.bottom : next.top - rect.bottom)
    // Horizontal movement stays in its row; vertical movement can reach a shorter row.
    if (gap < -1 || (horizontal && (next.top >= rect.bottom || next.bottom <= rect.top))) return
    var cross = Math.abs(horizontal ? (rect.top + rect.bottom - next.top - next.bottom) / 2 : (rect.left + rect.right - next.left - next.right) / 2)
    var distance = Math.max(0, gap)
    if (distance < best || (distance === best && cross < alignment)) { target = el; best = distance; alignment = cross }
  })
  if (target) target.focus()
}

export function remoteKey (e, closeDialog, requestExit) {
  if (e.defaultPrevented) return
  var $ = function (selector) { return document.querySelector(selector) }
  var key = { 13: 'Enter', 27: 'Escape', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 10009: 'Escape', 10252: 'MediaPlayPause' }[e.keyCode] || e.key
  var dialog = $('#selectdlg') || $('#ldlg') || $('#xdlg') || $('#vdlg') || $('#pdlg') || $('#sdlg') || $('#tdlg') || $('#mdlg') || $('#fsheet') || $('#hpanel')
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
  var tv = document.documentElement.classList.contains('tv')
  var a = document.activeElement
  if (dialog) {
    var controls = Array.prototype.slice.call(dialog.querySelectorAll('button:not(:disabled), input, select:not(:disabled), a[href], video, summary')).filter(function (el) { return el.offsetWidth !== 0 })
    var index = controls.indexOf(a), step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[key]
    if (a.tagName === 'INPUT' && !a.readOnly && (key === 'ArrowLeft' || key === 'ArrowRight')) return
    if (a.tagName === 'SELECT' && key !== 'Tab' && key !== 'ArrowLeft' && key !== 'ArrowRight') return
    if (a.tagName === 'VIDEO' && !a.controls && key === 'Enter' && $('#vpause')) { e.preventDefault(); $('#vpause').click(); return }
    if (a.tagName === 'VIDEO' && a.controls !== false && key !== 'Tab' && key !== 'ArrowUp' && key !== 'ArrowDown') return
    if (tv && /^Arrow/.test(key)) { e.preventDefault(); moveFocus(key, a, controls); return }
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
  if (tv && /^Arrow/.test(key) && a.tagName !== 'BODY' && a.tagName !== 'HTML') {
    if (a.tagName === 'INPUT' && !a.readOnly && (key === 'ArrowLeft' || key === 'ArrowRight')) return
    if (a.tagName === 'SELECT' && key !== 'ArrowLeft' && key !== 'ArrowRight') return
    var controls = Array.prototype.slice.call(document.querySelectorAll('header a, header button:not(:disabled), header input:not(:disabled), #filters button:not(:disabled), #filters select:not(:disabled), .clear-filters, #continue .card, #featured .card, main .card, main button:not(:disabled):not(.card-options), #downloads-config input:not(:disabled), #downloads-config button:not(:disabled), main ~ details summary, main ~ details[open] button:not(:disabled)'))
    e.preventDefault()
    moveFocus(key, a, controls)
    return
  }
  if (!a.classList.contains('card')) {
    if (a.tagName === 'BODY' || a.tagName === 'HTML') {
      if (/^Arrow|^Enter$/.test(key)) { e.preventDefault(); $('#q').focus() }
      return
    }
    if (key === 'ArrowDown' && a.id === 'q') { var f = $('.card'); if (f) { f.focus(); e.preventDefault(); return } }
    if (key === 'ArrowUp' && a.id === 'more') { var last = $('#grid .title-card:last-of-type .card'); if (last) { e.preventDefault(); last.focus(); return } }
    if (a.tagName === 'INPUT' && (key === 'ArrowLeft' || key === 'ArrowRight') && !a.readOnly) return
    if (a.tagName === 'SELECT' && key !== 'ArrowLeft' && key !== 'ArrowRight') return
    var header = Array.prototype.slice.call(document.querySelectorAll('header a, header button:not(:disabled), header input, #filters button:not(:disabled), #filters select:not(:disabled), .clear-filters, #downloads-config input, #downloads-config button:not(:disabled), main ~ details summary, main ~ details[open] button')).filter(function (el) { return el.offsetWidth !== 0 }) // CSS-hidden controls (e.g. .filters-button on TV) would swallow focus
    var position = header.indexOf(a), move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[key]
    if (position !== -1 && move) { e.preventDefault(); header[(position + move + header.length) % header.length].focus() }
    return
  }
  // Card sections top to bottom: Continuar viendo and Destacados (one row) have their own columns above the grid.
  var sections = [$('#continue'), $('#featured'), $('#grid')].filter(Boolean)
  var section = a.closest('#continue, #featured') || $('#grid'), at = sections.indexOf(section)
  var cards = Array.prototype.slice.call(section.querySelectorAll('.card')), i = cards.indexOf(a)
  var cols = section.id === 'featured' ? cards.length : getComputedStyle(section).gridTemplateColumns.split(' ').length
  var n = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - cols, ArrowDown: i + cols }[key]
  if (n === undefined) return
  e.preventDefault()
  var above = sections[at - 1] && sections[at - 1].querySelector('.card'), below = sections[at + 1] && sections[at + 1].querySelector('.card')
  if (n < 0) return (key === 'ArrowUp' && above || $('#q')).focus()
  if (cards[n]) cards[n].focus()
  else if (key === 'ArrowDown' && (below || $('#more'))) (below || $('#more')).focus()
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
