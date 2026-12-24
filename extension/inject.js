// Runs in the PAGE world (needs access to the page's navigator.mediaSession).
// Reads Media Session metadata + <audio>/<video> state and executes control commands.
(() => {
  if (window.__vinylInjected) return;
  window.__vinylInjected = true;

  /* Remember the page's own action handlers so we can call next/previous/seek on the site's behalf. */
  const handlers = {};
  try {
    const ms = navigator.mediaSession;
    const orig = ms.setActionHandler.bind(ms);
    ms.setActionHandler = (action, fn) => {
      if (fn) handlers[action] = fn;
      else delete handlers[action];
      return orig(action, fn);
    };
  } catch (e) {}

  /* Native DOM adapters for likes/dislikes on supported services (no faking) */
  const reactionSelectors = {
    yandex: {
      like: [
        'button[data-test-id="LIKE_BUTTON"]',
        'button[aria-label*="Нравится"]',
        'button[aria-label*="Мне нравится"]',
        '.player-controls__btn_like',
      ],
      dislike: [
        'button[data-test-id="DISLIKE_BUTTON"]',
        'button[aria-label*="Не нравится"]',
        'button[aria-label*="Не рекомендовать"]',
        '.player-controls__btn_dislike',
      ],
    },
    youtube: {
      like: [
        'ytmusic-player-bar #like-button-renderer button',
        'ytd-watch-metadata like-button-view-model button',
        '#segmented-like-button button',
      ],
      dislike: [
        'ytmusic-player-bar #dislike-button-renderer button',
        'ytd-watch-metadata dislike-button-view-model button',
        '#segmented-dislike-button button',
      ],
    },
    spotify: {
      like: [
        '[data-testid="now-playing-widget"] button[data-testid="add-button"]',
        '[data-testid="control-button-heart"]',
      ],
      dislike: [],
    },
    vk: {
      like: ['.audio_page_player_add', 'button[data-testid="audio-player-add"]'],
      dislike: [],
    },
  };

  const findReactionButtons = () => {
    const h = location.hostname;
    let group = null;
    if (/music\.yandex\./.test(h)) group = reactionSelectors.yandex;
    else if (/youtube\.com|youtu\.be/.test(h)) group = reactionSelectors.youtube;
    else if (/open\.spotify\.com/.test(h)) group = reactionSelectors.spotify;
    else if (/vk\.com|vkvideo\.ru/.test(h)) group = reactionSelectors.vk;
    if (!group) return { likeBtn: null, dislikeBtn: null };

    const pick = (list) => list.map((s) => document.querySelector(s)).find(Boolean) || null;
    return { likeBtn: pick(group.like), dislikeBtn: pick(group.dislike) };
  };

  const isBtnActive = (btn) =>
    !!btn &&
    (btn.getAttribute('aria-pressed') === 'true' ||
      btn.getAttribute('aria-checked') === 'true' ||
      btn.classList.contains('active') ||
      btn.classList.contains('liked') ||
      btn.classList.contains('disliked'));

  const pickMedia = () => {
    const els = Array.from(document.querySelectorAll('video,audio'));
    return (
      els.find((e) => !e.paused && !e.ended && e.readyState > 2) ||
      els.find((e) => e.currentTime > 0 && isFinite(e.duration)) ||
      els[0] ||
      null
    );
  };

  const artworkUrl = (md) => {
    const list = md && md.artwork ? Array.from(md.artwork) : [];
    if (!list.length) return '';
    const size = (a) => parseInt(String(a.sizes || '0').split('x')[0], 10) || 0;
    list.sort((a, b) => size(b) - size(a));
    try {
      return new URL(list[0].src, location.href).href;
    } catch (e) {
      return '';
    }
  };

  const build = () => {
    const ms = navigator.mediaSession;
    const md = ms && ms.metadata;
    const media = pickMedia();
    const mediaPlaying = !!media && !media.paused && !media.ended;
    const { likeBtn, dislikeBtn } = findReactionButtons();
    const base = {
      host: location.hostname,
      url: location.href,
      position: media && isFinite(media.currentTime) ? media.currentTime : 0,
      duration: media && isFinite(media.duration) ? media.duration : 0,
      canNext: !!handlers.nexttrack,
      canPrev: !!handlers.previoustrack,
      canLike: !!likeBtn,
      canDislike: !!dislikeBtn,
      liked: isBtnActive(likeBtn),
      disliked: isBtnActive(dislikeBtn),
    };
    if (md && md.title) {
      let state = media ? (mediaPlaying ? 'playing' : 'paused') : ms.playbackState === 'playing' ? 'playing' : 'paused';
      if (!media && ms.playbackState === 'none') state = 'none';
      return { ...base, state, title: md.title, artist: md.artist || '', album: md.album || '', artwork: artworkUrl(md) };
    }
    if (mediaPlaying && base.duration > 60) {
      const og = document.querySelector('meta[property="og:image"]');
      return {
        ...base,
        state: 'playing',
        weak: true,
        title: document.title.replace(/\s*[-–|]\s*YouTube.*$/i, ''),
        artist: location.hostname.replace(/^www\./, ''),
        album: '',
        artwork: og ? og.content : '',
      };
    }
    return { ...base, state: 'none' };
  };

  let lastSig = '';
  let lastSent = 0;
  const tick = () => {
    let s;
    try {
      s = build();
    } catch (e) {
      return;
    }
    const sig = [
      s.state,
      s.title,
      s.artist,
      s.album,
      s.artwork,
      Math.round(s.duration),
      s.canLike,
      s.canDislike,
      s.liked,
      s.disliked,
    ].join('|');
    const now = Date.now();
    const period = s.state === 'playing' ? 1000 : 4000;
    if (s.state === 'none') {
      if (lastSig !== 'none') {
        lastSig = 'none';
        window.postMessage({ __vinyl: 'state', payload: s }, '*');
      }
      return;
    }
    if (sig !== lastSig || now - lastSent >= period) {
      lastSig = sig;
      lastSent = now;
      window.postMessage({ __vinyl: 'state', payload: s }, '*');
    }
  };
  setInterval(tick, 1000);
  ['play', 'pause', 'ended', 'loadedmetadata'].forEach((ev) => document.addEventListener(ev, () => setTimeout(tick, 50), true));

  /* Control commands coming from the widget */
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.__vinyl !== 'cmd') return;
    const { cmd, value } = ev.data;
    const media = pickMedia();
    const call = (name, extra) => {
      if (handlers[name]) {
        handlers[name](Object.assign({ action: name }, extra || {}));
        return true;
      }
      return false;
    };
    try {
      if (cmd === 'toggle') {
        if (media) (media.paused ? media.play() : media.pause());
        else call(navigator.mediaSession.playbackState === 'playing' ? 'pause' : 'play');
      } else if (cmd === 'play') {
        if (media) media.play();
        else call('play');
      } else if (cmd === 'pause') {
        if (media) media.pause();
        else call('pause');
      } else if (cmd === 'next') call('nexttrack');
      else if (cmd === 'prev') call('previoustrack');
      else if (cmd === 'seek') {
        if (media && isFinite(value)) media.currentTime = value;
        else call('seekto', { seekTime: value });
      } else if (cmd === 'volume' && media) media.volume = Math.max(0, Math.min(1, value));
      else if (cmd === 'like') {
        const { likeBtn } = findReactionButtons();
        if (likeBtn) likeBtn.click();
      } else if (cmd === 'dislike') {
        const { dislikeBtn } = findReactionButtons();
        if (dislikeBtn) dislikeBtn.click();
      }
    } catch (e) {}
    setTimeout(tick, 150);
  });
})();
