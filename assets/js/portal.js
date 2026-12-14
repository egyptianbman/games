/* ============================================================
   Vibes — family game portal (no build step, no dependencies)
   - Loads games/registry.json and renders the card grid
   - Creator filter chips
   - Full-viewport iframe overlay with deep link (?game=<slug>)
   - Floating switcher pill (portal / picker / fullscreen)
   - Animated starfield backdrop (respects prefers-reduced-motion)
   ============================================================ */
(function () {
  'use strict';

  /* ---------- DOM refs ---------- */
  var grid = document.getElementById('game-grid');
  var chipsRow = document.getElementById('filter-chips');
  var statusEl = document.getElementById('status');
  var overlay = document.getElementById('overlay');
  var stage = document.getElementById('overlay-stage');
  var pill = document.getElementById('pill');
  var pillPortal = document.getElementById('pill-portal');
  var pillSelect = document.getElementById('pill-select');
  var pillFullscreen = document.getElementById('pill-fullscreen');
  var pillFullscreenLabel = document.getElementById('pill-fullscreen-label');

  /* ---------- State ---------- */
  var games = [];        // registry entries
  var activeSlug = null; // slug currently mounted in the overlay, or null
  var activeFilter = 'all';

  // Playful emoji used by the gradient cover fallback, per slug.
  var EMOJI = { 'tunnel': '\u{1F6F8}', 'solar-system': '\u{1FA90}', 'purrfect-stack': '\u{1F431}' };
  var DEFAULT_EMOJI = '\u{1F3AE}';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ============================================================
     Starfield backdrop
     ============================================================ */
  function initStarfield() {
    var canvas = document.getElementById('starfield');
    var ctx = canvas.getContext('2d');
    var stars = [];
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 0, h = 0;
    var rafId = null;
    var last = 0;

    function makeStars() {
      stars = [];
      // Density scales with viewport area, capped for perf.
      var count = Math.min(240, Math.round((w * h) / 9000));
      for (var i = 0; i < count; i++) {
        var tinted = Math.random() < 0.12; // a few colored stars
        stars.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: 0.3 + Math.random() * 1.1,
          base: 0.35 + Math.random() * 0.6,     // base alpha
          twSpeed: 0.4 + Math.random() * 1.4,   // twinkle speed
          phase: Math.random() * Math.PI * 2,
          vx: (Math.random() - 0.5) * 6,        // slow drift, px/s
          vy: (Math.random() - 0.5) * 4,
          color: tinted
            ? (Math.random() < 0.5 ? '170, 200, 255' : '230, 190, 255')
            : '255, 255, 255'
        });
      }
    }

    function resize() {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      makeStars();
      if (reduceMotion.matches) drawStatic();
    }

    function drawFrame(t) {
      ctx.clearRect(0, 0, w, h);
      var time = t / 1000;
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        var tw = 0.6 + 0.4 * Math.sin(time * s.twSpeed + s.phase);
        ctx.globalAlpha = s.base * tw;
        ctx.fillStyle = 'rgba(' + s.color + ', 1)';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function drawStatic() { drawFrame(0); }

    function loop(t) {
      var dt = last ? Math.min((t - last) / 1000, 0.1) : 0;
      last = t;
      // Drift with wrap-around at the edges.
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.x < -2) s.x = w + 2; else if (s.x > w + 2) s.x = -2;
        if (s.y < -2) s.y = h + 2; else if (s.y > h + 2) s.y = -2;
      }
      drawFrame(t);
      rafId = requestAnimationFrame(loop);
    }

    function applyMotionPref() {
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      last = 0;
      if (reduceMotion.matches) {
        drawStatic(); // one static sky, no animation
      } else {
        rafId = requestAnimationFrame(loop);
      }
    }

    var resizePending = false;
    window.addEventListener('resize', function () {
      if (resizePending) return;
      resizePending = true;
      requestAnimationFrame(function () { resizePending = false; resize(); });
    });

    if (typeof reduceMotion.addEventListener === 'function') {
      reduceMotion.addEventListener('change', applyMotionPref);
    }

    resize();
    applyMotionPref();
  }

  /* ============================================================
     Helpers
     ============================================================ */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Deterministic hue per creator name so each maker keeps a badge color.
  function creatorHue(name) {
    var hash = 0;
    for (var i = 0; i < name.length; i++) {
      hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    }
    return hash % 360;
  }

  // Two-stop gradient for the cover fallback, derived from the slug.
  function fallbackGradient(slug) {
    var hue = creatorHue(slug);
    return 'linear-gradient(135deg, hsl(' + hue + ' 65% 20%) 0%, ' +
           'hsl(' + ((hue + 40) % 360) + ' 70% 38%) 55%, ' +
           'hsl(' + ((hue + 75) % 360) + ' 75% 50%) 100%)';
  }

  function getQueryParam(name) {
    try {
      return new URLSearchParams(window.location.search).get(name);
    } catch (e) {
      return null;
    }
  }

  function findGame(slug) {
    for (var i = 0; i < games.length; i++) {
      if (games[i].slug === slug) return games[i];
    }
    return null;
  }

  /* ============================================================
     Filter chips
     ============================================================ */
  function renderChips() {
    chipsRow.textContent = '';
    var creators = [];
    games.forEach(function (g) {
      if (creators.indexOf(g.creator) === -1) creators.push(g.creator);
    });

    function makeChip(label, value) {
      var chip = el('button', 'chip', label);
      chip.type = 'button';
      chip.dataset.filter = value;
      chip.setAttribute('aria-pressed', String(activeFilter === value));
      chip.addEventListener('click', function () {
        if (activeFilter === value) return;
        activeFilter = value;
        syncChipStates();
        renderCards();
      });
      return chip;
    }

    chipsRow.appendChild(makeChip('All', 'all'));
    creators.forEach(function (c) { chipsRow.appendChild(makeChip(c, c)); });
  }

  function syncChipStates() {
    var chips = chipsRow.querySelectorAll('.chip');
    chips.forEach(function (chip) {
      chip.setAttribute('aria-pressed', String(chip.dataset.filter === activeFilter));
    });
  }

  /* ============================================================
     Game cards
     ============================================================ */
  function buildCard(game) {
    var card = el('article', 'card');
    card.dataset.slug = game.slug;

    // Cover acts as a play button too (keyboard reachable).
    var coverBtn = el('button', 'card-cover');
    coverBtn.type = 'button';
    coverBtn.setAttribute('aria-label', 'Play ' + game.title);

    var img = document.createElement('img');
    img.src = game.cover;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    // Cover screenshot may not exist yet: swap in a gradient + emoji.
    img.addEventListener('error', function () {
      img.remove();
      var fb = el('div', 'cover-fallback');
      fb.style.background = fallbackGradient(game.slug);
      fb.appendChild(el('span', 'cover-emoji', EMOJI[game.slug] || DEFAULT_EMOJI));
      fb.appendChild(el('span', 'cover-name', game.title));
      coverBtn.appendChild(fb);
    }, { once: true });
    coverBtn.appendChild(img);

    coverBtn.addEventListener('click', function () { openGame(game.slug); });

    var body = el('div', 'card-body');

    var head = el('div', 'card-head');
    head.appendChild(el('h2', 'card-title', game.title));
    var badge = el('span', 'badge', game.creator);
    badge.style.setProperty('--creator-hue', String(creatorHue(game.creator)));
    head.appendChild(badge);

    var tags = el('ul', 'tags');
    (game.tags || []).forEach(function (t) {
      tags.appendChild(el('li', 'tag', t));
    });

    var desc = el('p', 'card-desc', game.description || '');

    var play = el('button', 'play-btn');
    play.type = 'button';
    play.textContent = '\u25B6 Play';
    play.addEventListener('click', function () { openGame(game.slug); });

    body.appendChild(head);
    body.appendChild(tags);
    body.appendChild(desc);
    body.appendChild(play);

    card.appendChild(coverBtn);
    card.appendChild(body);
    return card;
  }

  function renderCards() {
    grid.textContent = '';
    var visible = games.filter(function (g) {
      return activeFilter === 'all' || g.creator === activeFilter;
    });
    visible.forEach(function (g) { grid.appendChild(buildCard(g)); });
    statusEl.textContent = visible.length === 0
      ? 'No games from this maker yet — more coming soon!'
      : '';
  }

  /* ============================================================
     Pill: game picker + fullscreen + auto-hide
     ============================================================ */
  function renderPillSelect() {
    pillSelect.textContent = '';
    games.forEach(function (g) {
      var opt = document.createElement('option');
      opt.value = g.slug;
      opt.textContent = g.title + ' — ' + g.creator;
      pillSelect.appendChild(opt);
    });
  }

  pillSelect.addEventListener('change', function () {
    if (pillSelect.value) openGame(pillSelect.value);
  });

  pillPortal.addEventListener('click', closeGame);

  pillFullscreen.addEventListener('click', function () {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(function () {});
    } else if (overlay.requestFullscreen) {
      // Fullscreen the OVERLAY so the pill stays visible inside it.
      overlay.requestFullscreen().catch(function () {});
    }
  });

  document.addEventListener('fullscreenchange', function () {
    var fs = !!document.fullscreenElement;
    pillFullscreenLabel.textContent = fs ? 'Exit full screen' : 'Full screen';
    pillFullscreen.setAttribute('aria-pressed', String(fs));
  });

  // Auto-hide the pill after ~2.5s without pointer activity.
  var pillTimer = null;
  function wakePill() {
    pill.classList.remove('is-dim');
    clearTimeout(pillTimer);
    pillTimer = setTimeout(function () {
      pill.classList.add('is-dim');
    }, 2500);
  }
  ['pointermove', 'pointerdown', 'touchstart', 'keydown'].forEach(function (evt) {
    window.addEventListener(evt, function () {
      if (!overlay.hidden) wakePill();
    }, { passive: true });
  });

  /* ============================================================
     Overlay: open / close / deep link
     ============================================================ */
  function openGame(slug) {
    var game = findGame(slug);
    if (!game) return;

    var wasOpen = activeSlug !== null;

    // Only the current game stays mounted: tear down any previous iframe.
    stage.textContent = '';
    activeSlug = slug;

    var iframe = document.createElement('iframe');
    iframe.src = game.url;
    iframe.title = game.title;
    iframe.allow = 'fullscreen; autoplay; gamepad';
    iframe.setAttribute('allowfullscreen', '');
    stage.appendChild(iframe);

    if (!wasOpen) {
      overlay.hidden = false;
      document.body.classList.add('overlay-open'); // lock page scroll
    }

    if (pillSelect.value !== slug) pillSelect.value = slug;

    // URL reflects the open game without adding history entries.
    var url = window.location.pathname + '?game=' + encodeURIComponent(slug);
    history.replaceState(null, '', url);

    wakePill();
    overlay.focus({ preventScroll: true });
  }

  function closeGame() {
    if (overlay.hidden) return;
    var closedSlug = activeSlug;

    // Remove the iframe entirely: frees memory and stops game loops.
    stage.textContent = '';
    activeSlug = null;
    overlay.hidden = true;
    document.body.classList.remove('overlay-open');

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(function () {});
    }

    // Restore the portal URL.
    history.replaceState(null, '', window.location.pathname);

    // Return focus to the card that launched this game.
    if (closedSlug) {
      var cover = grid.querySelector('[data-slug="' + closedSlug + '"] .card-cover');
      if (cover) cover.focus({ preventScroll: true });
    }
  }

  // Sync with browser back/forward.
  window.addEventListener('popstate', function () {
    var slug = getQueryParam('game');
    if (slug && findGame(slug)) {
      if (slug !== activeSlug) openGame(slug);
    } else {
      closeGame();
    }
  });

  // Escape closes the overlay unless we're in fullscreen
  // (in fullscreen, Esc is the browser's exit-fullscreen gesture).
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !overlay.hidden && !document.fullscreenElement) {
      closeGame();
    }
  });

  /* ============================================================
     Boot
     ============================================================ */
  function boot() {
    initStarfield();

    fetch('./games/registry.json')
      .then(function (res) {
        if (!res.ok) throw new Error('registry: HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        games = Array.isArray(data && data.games) ? data.games : [];
        renderChips();
        renderPillSelect();
        renderCards();

        // Deep link: /?game=<slug> opens that game right away.
        var slug = getQueryParam('game');
        if (slug && findGame(slug)) openGame(slug);
      })
      .catch(function (err) {
        statusEl.textContent = 'Could not load the game list. Please refresh the page.';
        // Non-fatal: starfield and page shell still work.
        if (window.console && console.warn) console.warn(err);
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
