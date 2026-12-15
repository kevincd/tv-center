// Search languages. Key: The RarBg `language` value, also the id the frontend uses.
// label: text shown in the UI. query: term used when the search box is empty (sources that need q).
// wiki: Wikipedia subdomain for poster fallback.
// Title markers (case-insensitive regex sources) for sources without server-side language filtering:
//   prefer: keeps the release even if `exclude` matches; include: required otherwise;
//   exclude: drops the release (The RarBg applies only this one, it already filters by language).
// Served by GET /api/languages and bundled into the frontend as the offline default.
export default {
  Spanish: {
    label: 'Español (España)',
    query: 'castellano',
    wiki: 'es',
    prefer: String.raw`\b(castellano|spain|espa[nñ]a)\b`,
    include: String.raw`\b(espa[nñ]ol|spanish|esp|spa|vose)\b`,
    exclude: String.raw`\b(latino|latina)\b`
  },
  English: {
    label: 'Inglés',
    query: 'english',
    wiki: 'en',
    include: String.raw`\b(english|ingl[eé]s|ingles|eng)\b`
  },
  Russian: {
    label: 'Ruso',
    query: 'rus',
    wiki: 'ru',
    include: String.raw`\b(rus|russian)\b|[А-Яа-яЁё]`
  }
}
