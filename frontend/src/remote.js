export function remoteKey (e, closeDialog) {
  var $ = function (selector) { return document.querySelector(selector) }
  var dialog = $('#vdlg') || $('#pdlg') || $('#sdlg') || $('#tdlg') || $('#mdlg')
  if (e.keyCode === 10009 || e.key === 'Escape') {
    if (dialog) { closeDialog(dialog.id); e.preventDefault() }
    return
  }
  var a = document.activeElement
  if (dialog) {
    var controls = Array.prototype.slice.call(dialog.querySelectorAll('button:not(:disabled), input, select:not(:disabled), a[href], video'))
    var index = controls.indexOf(a), step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (a.tagName === 'INPUT' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return
    if (a.tagName === 'SELECT' && e.key !== 'Tab' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    if (a.tagName === 'VIDEO' && e.key !== 'Tab') return
    if (e.key === 'Tab') step = e.shiftKey ? -1 : 1
    if (step) { e.preventDefault(); controls[(index + step + controls.length) % controls.length].focus() }
    return
  }
  if (a.classList.contains('card-options')) {
    var card = a.closest('.card')
    if (e.key === 'ArrowLeft') { e.preventDefault(); card.focus(); return }
    if (/^Arrow/.test(e.key)) a = card
  } else if (e.key === 'ArrowRight' && a.classList.contains('card')) {
    var options = a.querySelector('.card-options')
    if (options) { e.preventDefault(); options.focus(); return }
  }
  if (e.key === 'Enter' && a.classList.contains('card')) { e.preventDefault(); a.click(); return }
  if (!a.classList.contains('card')) {
    if (e.key === 'ArrowDown' && a.id === 'q') { var f = $('.card'); if (f) { f.focus(); e.preventDefault() } }
    return
  }
  var cards = Array.prototype.slice.call(document.querySelectorAll('.card')), i = cards.indexOf(a)
  var cols = getComputedStyle($('#grid')).gridTemplateColumns.split(' ').length
  var n = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - cols, ArrowDown: i + cols }[e.key]
  if (n === undefined) return
  e.preventDefault()
  if (n < 0) return $('#q').focus()
  if (cards[n]) cards[n].focus()
}
