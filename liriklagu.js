/*
  Name Scrape : Lirik Lagu (LRCLIB)
  Owner       : Kersio
  Base Web    : https://lrclib.net
  Type        : Search lirik
  Function    : lirik(query, { limit, synced })
  Input       : judul lagu / "artis judul"
  Output      : JSON { status, creator, query, total, result: [{ id, title, artist, album, duration, plain[], synced[]? }] }
  Saluran     : https://whatsapp.com/channel/0029VbDecTzElah1uM12wK2G
  Require     : Node.js 18+ (fetch bawaan)
  Note        : tanpa puppeteer, tanpa npm package, tanpa login. API publik lrclib.net (/api/search)
*/

const BASE = 'https://lrclib.net/api/search'
const UA = 'KersioScraper/1.0 (+https://whatsapp.com/channel/0029VbDecTzElah1uM12wK2G)'

function fmtDuration(sec) {
  sec = Math.round(sec || 0)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

// pecah lirik jadi array per baris (tanpa \n, tanpa baris kosong)
function toLines(text) {
  return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)
}

async function lirik(query, { limit = 3, synced = false } = {}) {
  if (!query) throw new Error('Query kosong')

  const res = await fetch(`${BASE}?q=${encodeURIComponent(query)}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' }
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()

  // hanya yang punya lirik (buang instrumental / kosong)
  const result = data
    .filter(x => x && !x.instrumental && (x.plainLyrics || x.syncedLyrics))
    .slice(0, limit)
    .map(x => {
      const item = {
        id: x.id,
        title: x.trackName,
        artist: x.artistName,
        album: x.albumName,
        duration: fmtDuration(x.duration),
        plain: toLines(x.plainLyrics || (x.syncedLyrics || '').replace(/^\[[^\]]*\]\s?/gm, ''))
      }
      if (synced && x.syncedLyrics) item.synced = toLines(x.syncedLyrics)
      // buang field kosong supaya tidak ada null
      for (const k of Object.keys(item)) if (item[k] === null || item[k] === undefined || item[k] === '') delete item[k]
      return item
    })

  if (!result.length) throw new Error('Lirik tidak ditemukan')
  return { status: true, creator: 'Kersio', query, total: result.length, result }
}

module.exports = lirik

if (require.main === module) {
  const argv = process.argv.slice(2)
  const flags = { synced: argv.includes('--synced') }
  const li = argv.indexOf('--limit')
  if (li !== -1) flags.limit = parseInt(argv[li + 1]) || 3
  const query = argv.filter((a, i) => !a.startsWith('-') && argv[i - 1] !== '--limit').join(' ')

  if (!query) {
    console.log('Pemakaian:\n  node lirik.js "judul lagu"\n  node lirik.js "artis judul" --limit 5\n  node lirik.js "judul lagu" --synced   (sertakan lirik berwaktu .lrc)')
    process.exit(1)
  }

  lirik(query, flags)
    .then(r => console.log(JSON.stringify(r, null, 2)))
    .catch(e => console.log(JSON.stringify({ status: false, creator: 'Kersio', error: e.message }, null, 2)))
}

