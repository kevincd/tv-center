document.documentElement.classList.add('tv')

if (typeof tizen !== 'undefined') {
  try { tizen.tvinputdevice.registerKey('MediaPlayPause') } catch (error) { console.warn('MediaPlayPause registration failed', error) }
  document.addEventListener('keydown', function (event) {
    if (event.defaultPrevented || event.keyCode !== 10009 || document.querySelector('[role="dialog"]')) return
    event.preventDefault()
    try { tizen.application.getCurrentApplication().hide() } catch (error) { console.warn('Could not hide TV Center', error) }
  })
}

document.addEventListener('visibilitychange', function () {
  var video = document.querySelector('#player')
  if (document.hidden && video) video.pause()
})
