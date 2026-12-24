(() => {
  const SERVER_LIBRARY_URL = 'http://127.0.0.1:41735/library';
  const MAX_TRACKS = 500;
  const MAX_ITEMS = 300;
  const DEBOUNCE_MS = 1200;

  let syncTimer = null;
  let lastHash = '';

  const absUrl = (href) => {
    if (!href) return undefined;
    try {
      return new URL(href, location.origin).toString();
    } catch {
      return undefined;
    }
  };

  const coverFromUri = (uri) => {
    if (!uri || typeof uri !== 'string') return undefined;
    const clean = uri.startsWith('//') ? `https:${uri}` : uri;
    if (!/^https?:\/\//.test(clean)) return undefined;
    return clean.includes('%%') ? clean.replace('%%', '200x200') : clean;
  };

  function detectUserSlug() {
    const m = location.pathname.match(/\/users\/([^/]+)/);
    if (m && m[1]) return decodeURIComponent(m[1]);
    const link = document.querySelector('a[href*="/users/"][href*="/tracks"]');
    if (link) {
      const lm = link.getAttribute('href')?.match(/\/users\/([^/]+)/);
      if (lm && lm[1]) return decodeURIComponent(lm[1]);
    }
    return null;
  }

  async function tryFetchJson(url) {
    try {
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  function parseLikedFromDom() {
    const rows = [
      ...document.querySelectorAll(
        '[data-testid="TRACK"], [class*="Track_root"], [class*="PlaylistPage_tracks"] [class*="row"], .d-track',
      ),
    ];
    const seen = new Set();
    const out = [];

    for (const row of rows) {
      if (out.length >= MAX_TRACKS) break;
      const titleEl =
        row.querySelector('[data-testid="TRACK_TITLE"], [class*="Meta_title"], a[href*="/track/"]') ||
        row.querySelector('a, span');
      const artistEl = row.querySelector('[data-testid="SEPARATED_ARTIST_NAMES"], [class*="Meta_artists"]');
      const albumEl = row.querySelector('a[href*="/album/"]');
      const img = row.querySelector('img');
      const link = row.querySelector('a[href*="/track/"]') || albumEl;

      const title = (titleEl?.textContent || '').trim();
      const artist = (artistEl?.textContent || '').trim() || 'Неизвестный исполнитель';
      const album = (albumEl?.textContent || '').trim() || undefined;
      const url = absUrl(link?.getAttribute('href'));
      const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      if (!title || seen.has(key)) continue;
      seen.add(key);

      out.push({
        id: `dom-track:${url || out.length}`,
        title,
        artist,
        album,
        coverUrl: coverFromUri(img?.getAttribute('src') || img?.getAttribute('data-src')),
        url,
      });
    }
    return out;
  }

  function parseCardsFromDom(selector, kind) {
    const nodes = [...document.querySelectorAll(selector)].slice(0, MAX_ITEMS);
    const seen = new Set();
    const out = [];

    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      const anchor = el.matches('a[href]') ? el : el.querySelector('a[href]');
      const href = anchor ? absUrl(anchor.getAttribute('href')) : undefined;
      const img = el.querySelector('img');
      const coverUrl = coverFromUri(img?.getAttribute('src') || img?.getAttribute('data-src'));
      const texts = [...el.querySelectorAll('span, div, a')]
        .map((n) => (n.textContent || '').trim())
        .filter((t, idx, arr) => t && t.length < 140 && arr.indexOf(t) === idx);
      const title = texts[0] || '';
      const artist = texts[1] || (kind === 'playlists' ? 'Плейлист' : 'Неизвестный исполнитель');
      const key = `${href || title.toLowerCase()}::${artist.toLowerCase()}`;
      if (!title || seen.has(key)) continue;
      seen.add(key);

      if (kind === 'albums') {
        out.push({
          id: `dom-album:${href || i}`,
          title,
          artist,
          coverUrl,
          url: href,
        });
      } else {
        out.push({
          id: `dom-playlist:${href || i}`,
          title,
          owner: artist,
          coverUrl,
          url: href,
        });
      }
    }
    return out;
  }

  async function collectLibrary() {
    const liked = [];
    const albums = [];
    const playlists = [];

    const user = detectUserSlug();
    if (user) {
      const [tracksJson, albumsJson, playlistsJson] = await Promise.all([
        tryFetchJson(`${location.origin}/handlers/library.jsx?owner=${encodeURIComponent(user)}&filter=tracks`),
        tryFetchJson(`${location.origin}/handlers/library.jsx?owner=${encodeURIComponent(user)}&filter=albums`),
        tryFetchJson(`${location.origin}/handlers/library.jsx?owner=${encodeURIComponent(user)}&filter=playlists`),
      ]);

      if (Array.isArray(tracksJson?.tracks)) {
        for (const t of tracksJson.tracks.slice(0, MAX_TRACKS)) {
          const artists = Array.isArray(t.artists) ? t.artists.map((a) => a.name).filter(Boolean).join(', ') : '';
          const albumObj = Array.isArray(t.albums) ? t.albums[0] : null;
          liked.push({
            id: `ym-track:${t.id}`,
            title: String(t.title || 'Без названия'),
            artist: artists || 'Неизвестный исполнитель',
            album: albumObj?.title ? String(albumObj.title) : undefined,
            duration: typeof t.durationMs === 'number' ? Math.round(t.durationMs / 1000) : undefined,
            coverUrl: coverFromUri(t.ogImage || albumObj?.coverUri || t.coverUri),
            url: albumObj?.id ? `${location.origin}/album/${albumObj.id}/track/${t.id}` : undefined,
          });
        }
      }

      if (Array.isArray(albumsJson?.albums)) {
        for (const a of albumsJson.albums.slice(0, MAX_ITEMS)) {
          const artists = Array.isArray(a.artists) ? a.artists.map((x) => x.name).filter(Boolean).join(', ') : '';
          albums.push({
            id: `ym-album:${a.id}`,
            title: String(a.title || 'Без названия'),
            artist: artists || 'Неизвестный исполнитель',
            year: typeof a.year === 'number' ? a.year : undefined,
            trackCount: typeof a.trackCount === 'number' ? a.trackCount : undefined,
            coverUrl: coverFromUri(a.coverUri || a.ogImage),
            url: `${location.origin}/album/${a.id}`,
          });
        }
      }

      if (Array.isArray(playlistsJson?.playlists)) {
        for (const p of playlistsJson.playlists.slice(0, MAX_ITEMS)) {
          const owner = p.owner?.login || p.owner?.name;
          playlists.push({
            id: `ym-playlist:${p.uid}:${p.kind}`,
            title: String(p.title || 'Без названия'),
            owner: owner ? String(owner) : undefined,
            trackCount: typeof p.trackCount === 'number' ? p.trackCount : undefined,
            coverUrl: coverFromUri(p.ogImage || p.cover?.uri),
            url: owner ? `${location.origin}/users/${encodeURIComponent(owner)}/playlists/${p.kind}` : undefined,
          });
        }
      }
    }

    if (!liked.length) liked.push(...parseLikedFromDom());
    if (!albums.length) albums.push(...parseCardsFromDom('a[href*="/album/"]', 'albums'));
    if (!playlists.length) playlists.push(...parseCardsFromDom('a[href*="/playlists/"]', 'playlists'));

    return {
      source: 'extension:yandex-music',
      liked,
      albums,
      playlists,
    };
  }

  function sendToBridge(payload) {
    return new Promise((resolve) => {
      if (chrome.runtime?.sendMessage) {
        try {
          chrome.runtime.sendMessage({ type: 'yandex-library', payload }, (resp) => {
            if (!chrome.runtime.lastError && resp?.ok) {
              resolve(true);
              return;
            }
            resolve(false);
          });
          return;
        } catch {}
      }
      resolve(false);
    });
  }

  async function pushLibrary(force = false) {
    const payload = await collectLibrary();
    if (!payload.liked.length && !payload.albums.length && !payload.playlists.length) return;

    const hash = JSON.stringify([
      payload.liked.map((x) => x.id),
      payload.albums.map((x) => x.id),
      payload.playlists.map((x) => x.id),
    ]);
    if (!force && hash === lastHash) return;

    const sentViaBg = await sendToBridge(payload);
    if (!sentViaBg) {
      try {
        await fetch(SERVER_LIBRARY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch {}
    }
    lastHash = hash;
  }

  function scheduleSync(force = false) {
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => void pushLibrary(force), DEBOUNCE_MS);
  }

  chrome.runtime?.onMessage?.addListener((msg) => {
    if (msg?.type === 'VINYL_SYNC_LIBRARY') {
      void pushLibrary(true);
    }
  });

  const observer = new MutationObserver(() => scheduleSync(false));
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }

  setTimeout(() => void pushLibrary(true), 1500);
})();