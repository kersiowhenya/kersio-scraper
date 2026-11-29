/*
 * Name Scrape : Facebook Video Downloader 
 * Owner       : Kersio
 * Base Web    : https://www.facebook.com
 * Type        : Scraper 
 * Function    : Ambil link video Facebook (HD/SD) langsung dari halaman publik
 * Input       : URL video Facebook 
 * Output      : JSON 
 * Saluran     : https://whatsapp.com/channel/0029VbDecTzElah1uM12wK2G
 * Require     : Node.js 18+ (fetch bawaan), tanpa library tambahan
 * Note        : Hanya video publik. Struktur Facebook sering berubah. 
 */

const fs = require('fs');
const path = require('path');

const CHROME = {
  name: 'chrome',
  ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
};
const MOBILE = {
  name: 'mobile',
  ua: 'Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
};
const CRAWLER = {
  name: 'crawler',
  ua: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
};

const HD_KEYS = ['browser_native_hd_url', 'playable_url_quality_hd', 'hd_src_no_ratelimit', 'hd_src'];
const SD_KEYS = ['browser_native_sd_url', 'playable_url', 'sd_src_no_ratelimit', 'sd_src'];

function isFacebookUrl(url) {
  try {
    const host = new URL(url).hostname;
    return /(^|\.)(facebook\.com|fb\.watch|fb\.com)$/i.test(host);
  } catch {
    return false;
  }
}

function isCrawlerLink(u) {
  return /lookaside\.fbsbx\.com/i.test(u || '');
}

function fail(error, message, detail) {
  const r = { success: false, error, message, result: null, caption: null };
  if (detail) r.detail = detail;
  return r;
}

function unescapeJson(s) {
  try {
    return JSON.parse('"' + s + '"');
  } catch {
    return s.replace(/\\\//g, '/').replace(/\\u0025/g, '%').replace(/\\u0026/g, '&');
  }
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function cleanTitle(t) {
  if (!t) return t;
  return t
    .replace(/^[\d.,]+[KMB]?\s*views?\s*[·|]\s*/i, '')
    .replace(/^[\d.,]+[KMB]?\s*reactions?\s*[·|]\s*/i, '')
    .replace(/^\|\s*/, '')
    .trim();
}

function pickJson(html, keys) {
  for (const k of keys) {
    const m = html.match(new RegExp('"' + k + '"\\s*:\\s*"([^"]+)"'));
    if (m) return unescapeJson(m[1]);
  }
  return null;
}

function pickMeta(html, prop) {
  const a = html.match(new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]+content=["\']([^"\']*)["\']', 'i'));
  const b = html.match(new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']' + prop + '["\']', 'i'));
  const m = a || b;
  return m ? decodeEntities(m[1]) : null;
}

function extractId(text) {
  if (!text) return null;
  const patterns = [
    /[?&]v=(\d{8,})/,
    /\/(?:reel|videos?)\/(\d{8,})/,
    /media_id=(\d{8,})/,
    /"video_id"\s*:\s*"(\d{8,})"/,
    /"videoId"\s*:\s*"(\d{8,})"/
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[1];
  }
  return null;
}

async function getHtml(url, agent, timeout) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
    headers: {
      'User-Agent': agent.ua,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Mode': 'navigate'
    }
  });
  const html = await res.text();
  return { status: res.status, finalUrl: res.url, html };
}

function extract(html) {
  const media = [];
  const crawler = [];
  const seen = new Set();
  const add = (quality, u) => {
    if (!u || seen.has(u)) return;
    seen.add(u);
    if (isCrawlerLink(u)) crawler.push(u);
    else media.push({ type: 'video', quality, url: u });
  };
  add('HD', pickJson(html, HD_KEYS));
  add('SD', pickJson(html, SD_KEYS));
  add('SD', pickMeta(html, 'og:video:secure_url') || pickMeta(html, 'og:video:url') || pickMeta(html, 'og:video'));
  return {
    media,
    crawler,
    title: cleanTitle(pickMeta(html, 'og:title') || pickMeta(html, 'og:description')),
    thumbnail: pickMeta(html, 'og:image')
  };
}

async function resolveMedia(item, timeout) {
  try {
    const res = await fetch(item.url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeout),
      headers: { 'User-Agent': CHROME.ua, 'Range': 'bytes=0-0' }
    });
    const type = res.headers.get('content-type') || '';
    const range = res.headers.get('content-range');
    item.playable = type.startsWith('video');
    if (range) item.size = Number(range.split('/')[1]) || null;
    if (res.body) await res.body.cancel();
  } catch {
    item.playable = null; // tidak bisa dicek, anggap mungkin bisa
  }
}

function buildCaption(url, title, media) {
  const lines = ['*FACEBOOK DOWNLOADER*', ''];
  if (title) lines.push('📝 Judul : ' + title.slice(0, 120));
  lines.push('🔗 Sumber : ' + url);
  lines.push('🎬 Kualitas : ' + media.map((m) => m.quality).join(', '));
  if (media[0] && media[0].size) {
    lines.push('📦 Ukuran : ' + (media[0].size / 1048576).toFixed(1) + ' MB');
  }
  lines.push('', 'Video sedang dikirim, tunggu sebentar ya...');
  return lines.join('\n');
}

async function fbdl(url, opts = {}) {
  const timeout = opts.timeout || 15000;
  try {
    if (!url || typeof url !== 'string') {
      return fail('EMPTY_URL', 'URL video Facebook tidak boleh kosong.');
    }
    url = url.trim();
    if (!isFacebookUrl(url)) {
      return fail('INVALID_URL', 'Link tidak valid. Kirim link video Facebook yang benar.');
    }

    const tried = [];
    const queue = [{ u: url, agents: [CHROME, MOBILE, CRAWLER] }];
    const seenUrls = new Set([url]);
    let title = null;
    let thumbnail = null;
    let media = null;

    for (let i = 0; i < queue.length && !media; i++) {
      const { u, agents } = queue[i];
      for (const agent of agents) {
        let page;
        try {
          page = await getHtml(u, agent, timeout);
        } catch (e) {
          tried.push({ url: u, agent: agent.name, error: e.name });
          continue;
        }

        const data = extract(page.html);
        title = title || data.title;
        thumbnail = thumbnail || data.thumbnail;
        tried.push({
          url: u,
          agent: agent.name,
          status: page.status,
          finalUrl: page.finalUrl.slice(0, 120),
          size: page.html.length,
          real: data.media.length,
          crawler: data.crawler.length
        });

        const id = extractId(page.finalUrl) || extractId(page.html) || extractId(data.crawler[0]);
        if (id) {
          const extra = [
            { u: 'https://www.facebook.com/watch/?v=' + id, agents: [CHROME, MOBILE] },
            { u: 'https://www.facebook.com/video/embed?video_id=' + id, agents: [CHROME, MOBILE] },
            { u: 'https://m.facebook.com/watch/?v=' + id, agents: [MOBILE, CHROME] }
          ];
          for (const e of extra) {
            if (!seenUrls.has(e.u)) {
              seenUrls.add(e.u);
              queue.push(e);
            }
          }
        }

        if (data.media.length) {
          for (const m of data.media) await resolveMedia(m, timeout);
          const ok = data.media.filter((m) => m.playable !== false);
          if (ok.length) {
            media = ok;
            break;
          }
        }
      }
    }

    if (!media) {
      const blocked = tried.some((t) => /login|checkpoint/i.test(t.finalUrl || ''));
      return fail(
        blocked ? 'LOGIN_REQUIRED' : 'NOT_FOUND',
        blocked
          ? 'Video ini privat atau butuh login Facebook.'
          : 'Link video asli tidak ditemukan. Pastikan videonya publik, lalu coba lagi.',
        { tried }
      );
    }

    const result = {
      source: url,
      title,
      thumbnail,
      total: media.length,
      media
    };
    if (opts.debug) result.tried = tried;

    return {
      success: true,
      error: null,
      message: 'Berhasil mengambil video (' + media.map((m) => m.quality).join(', ') + ').',
      result,
      caption: buildCaption(url, title, media)
    };
  } catch (e) {
    if (e.name === 'TimeoutError' || e.name === 'AbortError') {
      return fail('TIMEOUT', 'Server Facebook terlalu lama merespons. Coba lagi nanti.');
    }
    return fail('NETWORK_ERROR', 'Gagal terhubung ke Facebook. Cek koneksi internetmu.');
  }
}

async function saveFile(item, dir, index) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'fb_' + Date.now() + '_' + index + '.mp4');
  const res = await fetch(item.url, {
    redirect: 'follow',
    headers: { 'User-Agent': CHROME.ua }
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const type = res.headers.get('content-type') || '';
  if (!type.startsWith('video')) throw new Error('bukan file video (' + type + ')');
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

module.exports = fbdl;
module.exports.fbdl = fbdl;

if (require.main === module) {
  const args = process.argv.slice(2);
  const save = args.includes('--save');
  const debug = args.includes('--debug');
  const url = args.find((a) => !a.startsWith('--'));

  if (!url) {
    console.log('Cara pakai: node fbdl.js <url video facebook> [--save] [--debug]');
    process.exit(1);
  }

  (async () => {
    const res = await fbdl(url, { debug });
    console.log(JSON.stringify(res, null, 2));
    if (res.success && save) {
      const dir = path.join(__dirname, 'downloads');
      for (let i = 0; i < res.result.media.length; i++) {
        try {
          console.log('Tersimpan:', await saveFile(res.result.media[i], dir, i + 1));
        } catch (e) {
          console.log('Gagal menyimpan media ' + (i + 1) + ':', e.message);
        }
      }
    }
    process.exit(res.success ? 0 : 1);
  })();
}
