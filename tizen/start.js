document.documentElement.classList.add('tv')

if (typeof tizen !== 'undefined') {
  try { tizen.tvinputdevice.registerKey('MediaPlayPause') } catch (error) { console.warn('MediaPlayPause registration failed', error) }

}

document.addEventListener('visibilitychange', function () {
  var video = document.querySelector('#player')
  if (document.hidden && video) video.pause()
})
