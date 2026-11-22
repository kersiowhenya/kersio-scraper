/*
  Name Scrape : YouTube Music Search & Download
  Owner       : Kersio
  Base Web    : https://music.youtube.com
  Type        : Search + Download (mp3)
  Function    : ytmusic(query, { limit, download, outDir })
  Input       : judul lagu / nama artis, atau link YouTube / YouTube Music
  Output      : JSON { status, query, total, result: [{ id, title, artist, album, duration, duration_seconds, views, thumbnail, url, file? }] }
  Saluran     : https://whatsapp.com/channel/0029VbDecTzElah1uM12wK2G
  Require     : Node.js, yt-dlp, ffmpeg (Termux: pkg install nodejs yt-dlp ffmpeg)
  Note        : tanpa puppeteer, tanpa npm package. Pakai yt-dlp seperti youtube.js
*/

const { execFile } = require('child_process')
const fs = require('fs')
const path = require('path')

function run(args, timeout = 180000) {
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', args, { maxBuffer: 1024 * 1024 * 50, timeout }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).trim().split('\n').pop()))
      resolve(stdout)
    })
  })
}

function fmtDuration(sec) {
  sec = Math.round(sec || 0)
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = String(sec % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

function cleanArtist(name) {
  return (name || '').replace(/\s*-\s*Topic$/i, '').trim()
}

// ambil data lengkap dari 1 video, semua field dijamin terisi
function normalize(e) {
  const artist =
    cleanArtist(e.artist) ||
    cleanArtist(Array.isArray(e.artists) ? e.artists.join(', ') : '') ||
    cleanArtist(e.creator) ||
    cleanArtist(e.uploader) ||
    cleanArtist(e.channel) ||
    'Unknown Artist'

  const item = {
    id: e.id,
    title: e.track || e.title,
    artist,
    album: e.album || null,
    duration: fmtDuration(e.duration),
    duration_seconds: Math.round(e.duration || 0),
    views: e.view_count ?? null,
    thumbnail: e.thumbnail || null,
    url: `https://music.youtube.com/watch?v=${e.id}`
  }
  // buang field yang memang tidak tersedia (misal album) supaya tidak ada null
  for (const k of Object.keys(item)) if (item[k] === null || item[k] === undefined || item[k] === '') delete item[k]
  return item
}

async function getInfo(id) {
  const out = await run(['--no-playlist', '--skip-download', '-J', `https://music.youtube.com/watch?v=${id}`], 90000)
  return normalize(JSON.parse(out))
}

// jalankan paralel dengan batas (Termux jangan kebanyakan)
async function pool(items, size, fn) {
  const res = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      try { res[idx] = await fn(items[idx]) } catch { res[idx] = null }
    }
  }))
  return res.filter(Boolean)
}

async function searchIds(query, limit) {
  const take = limit * 3 // cadangan karena hasil album/playlist dibuang
  const target = 'https://music.youtube.com/search?q=' + encodeURIComponent(query)
  let out
  try {
    out = await run(['--flat-playlist', '-J', '--playlist-end', String(take), target], 60000)
  } catch (e) {
    out = await run(['--flat-playlist', '-J', `ytsearch${take}:${query} audio`], 60000)
  }
  const data = JSON.parse(out)
  // hanya ID video (11 karakter), buang browse id seperti MPREb_ (album/artis)
  return (data.entries || [])
    .filter(e => e && /^[\w-]{11}$/.test(e.id || ''))
    .map(e => e.id)
    .slice(0, limit)
}

function idFromUrl(url) {
  const m = url.match(/[?&]v=([\w-]{11})/) || url.match(/youtu\.be\/([\w-]{11})/)
  return m ? m[1] : null
}

async function download(item, outDir) {
  fs.mkdirSync(outDir, { recursive: true })
  const out = await run([
    '--no-playlist',
    '-x', '--audio-format', 'mp3', '--audio-quality', '0',
    '-o', path.join(outDir, '%(title)s.%(ext)s'),
    '--print', 'after_move:filepath',
    item.url
  ], 600000)
  return out.trim().split('\n').pop()
}

async function ytmusic(query, { limit = 5, download: dl = false, outDir = 'music' } = {}) {
  if (!query) throw new Error('Query / link kosong')

  let ids
  if (/^https?:\/\//i.test(query)) {
    const id = idFromUrl(query)
    if (!id) throw new Error('Link tidak valid')
    ids = [id]
  } else {
    ids = await searchIds(query, limit)
  }
  if (!ids.length) throw new Error('Tidak ada hasil')

  const result = await pool(ids, 3, getInfo)
  if (!result.length) throw new Error('Gagal mengambil detail lagu')

  if (dl) result[0].file = await download(result[0], outDir)
  return { status: true, query, total: result.length, result }
}

module.exports = ytmusic

if (require.main === module) {
  const argv = process.argv.slice(2)
  const flags = { download: argv.includes('--download') || argv.includes('-d') }
  const li = argv.indexOf('--limit')
  if (li !== -1) flags.limit = parseInt(argv[li + 1]) || 5
  const query = argv.filter((a, i) => !a.startsWith('-') && argv[i - 1] !== '--limit').join(' ')

  if (!query) {
    console.log('Pemakaian:\n  node ytmusic.js "judul lagu"\n  node ytmusic.js "judul lagu" --limit 10\n  node ytmusic.js "judul lagu" --download\n  node ytmusic.js https://music.youtube.com/watch?v=xxxx --download')
    process.exit(1)
  }

  ytmusic(query, flags)
    .then(r => console.log(JSON.stringify(r, null, 2)))
    .catch(e => console.log(JSON.stringify({ status: false, error: e.message }, null, 2)))
}
