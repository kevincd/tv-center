export function mediaUrl (value, pageUrl) {
  var url, page = new URL(pageUrl)
  try { url = new URL(value.trim(), page) } catch (_) {
    throw new Error('Escribe una URL de vídeo válida.')
  }
  if (!value.trim() || !/^https?:$/.test(url.protocol)) {
    throw new Error('Usa una URL HTTP o HTTPS de vídeo. Un magnet necesita un servidor de streaming.')
  }
  if (page.protocol === 'https:' && url.protocol === 'http:') {
    throw new Error('Esta web HTTPS necesita vídeo por HTTPS. Para contenido local, abre la web desde la Raspberry.')
  }
  return url.href
}

export function webtorUrl (magnet) {
  return 'https://webtor.io/ext/magnet?url=' + encodeURIComponent(magnet)
}
