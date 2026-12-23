// Rutor search page → torrents of one Russian title. Rutor has no JSON API and no IMDb ids, so identity is the exact
// Russian title plus the year: "Универ" must not return "Универ. Молодые".
var video = /rip|web-?dl|remux|hdtv|iptv|blu-?ray|dvb|\b(?:720|1080|2160)[pр]/i, disc = /dvd[59]/i // soundtracks and books share titles; disc images do not play
var units = { KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 }

function plain(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').trim()
}
function same(title) { return title.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() }

export function rutorUrl(title) {
  return 'https://rutor.info/search/0/0/000/2/' + encodeURIComponent(title.replace(/[/\\]/g, ' ')) // 2 = most seeded first
}

// Rows shaped like RarBg results, with the title's IMDb id.
export function rutorResults(html, item) {
  if (!html.includes('<div id="index">')) throw new Error('Invalid Rutor response')
  return html.split(/<tr class="(?:gai|tum)">/).slice(1).map(function (row) {
    var link = row.match(/<a href="\/torrent\/[^"]*">([\s\S]*?)<\/a>/), hash = row.match(/urn:btih:([a-f0-9]{40})/i)
    var seeds = row.match(/<span class="green">([\s\S]*?)<\/span>/), size = plain(row).match(/([\d.]+) ([KMGT]B)/)
    if (!link || !hash) return null
    var name = plain(link[1]), year = name.match(/\((\d{4})/)
    var titles = name.split(/\s*[[(]/)[0].split(' / ').map(same)
    if (!titles.includes(same(item.originalTitle)) || !video.test(name) || disc.test(name)) return null
    // Later seasons carry later years; a film's year may differ by one between databases.
    if (item.type === 'movie' ? !year || Math.abs(year[1] - item.year) > 1 : year && +year[1] < item.year - 1) return null
    // "10x01-23" is a season pack, not episode 1. RUS: the site's releases of a Russian title, readable by every client's language rules.
    name = name.replace(/(^|[^\d-])(\d{1,2})[xх](\d{2,3}-\d{2,3})/i, '$1S$2 $3') + ' RUS'
    return { infoHash: hash[1], imdb: item.id, name: name, seeders: seeds ? +plain(seeds[1]) || 0 : 0,
      size: size ? Math.round(size[1] * units[size[2]]) : 0, source: 'rutor' }
  }).filter(Boolean)
}
