/*
 * Flappy Birdie
 * Plain HTML5 canvas + JavaScript. No engine, no libraries, no build step:
 * open index.html (or host the folder anywhere) and play.
 */
(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Tuning. World units are the pixels of the original 400x500 layout.
  // ---------------------------------------------------------------------------
  const W = 400;
  const H = 500;
  const GROUND_Y = 453;               // top of the grass strip

  const GRAVITY = 1500;               // px/s^2   (original Platform gravity)
  const FLAP_VELOCITY = -500;         // px/s     (original JUMPSTRENGTH)
  const MAX_FALL = 1000;              // px/s     (original max fall speed)
  const SCROLL_SPEED = 300;           // px/s     (original SCROLLSPEED)
  const PIPE_SPACING = 300;           // px       (one pipe per second, as before)

  const PIPE_W = 70;                  // width of the pipe lip
  const LIP_H = 37;
  const BODY_X = 8;                   // pipe shaft inset inside the lip
  const BODY_W = 55;
  const GAP = 160;                    // opening between the two lips
  const GAP_TOP_MIN = 72;             // keep every opening on screen...
  const GAP_TOP_MAX = GROUND_Y - 44 - GAP;  // ...and above the ground
  const GAP_MAX_STEP = 130;           // max height change between neighbouring pipes
  const FIRST_PIPE_X = W + 160;

  const BIRD_X = 80;
  const BIRD_R = 9.5;                 // collision circle around the body
  const BIRD_REST_Y = GROUND_Y - 15;  // where the bird lies after a crash
  const CEILING_Y = -24;
  const TITLE_BIRD = { x: W / 2, y: 258 };
  const READY_BIRD = { x: BIRD_X, y: 222 };

  const NIGHT_EVERY = 10;             // day <-> night every 10 points
  const THEME_FADE = 1.6;             // seconds for a full day/night crossfade
  const TITLE_THEME_CYCLE = 7;        // the menu shows off both looks
  const BOARD_SIZE = 3;
  const STEP = 1 / 240;               // physics sub-step, keeps jumps identical at any frame rate

  // images/bird-flap.png: three 35x33 frames (wing up, mid, down)
  const BIRD_FRAME_W = 35;
  const BIRD_FRAME_H = 33;
  const BIRD_ANCHOR_X = 19;
  const BIRD_ANCHOR_Y = 17;
  const WING_CYCLE = [0, 1, 2, 1];
  const WING_MID = 1;

  const REDUCED_MOTION = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mod = (a, n) => ((a % n) + n) % n;

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  // Deterministic random numbers, so the skyline looks the same every visit.
  function seededRandom(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem('flappybirdie.' + key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem('flappybirdie.' + key, JSON.stringify(value)); } catch (e) { /* private mode */ }
    },
  };

  // ---------------------------------------------------------------------------
  // Sound: tiny synthesized effects, no audio files
  // ---------------------------------------------------------------------------
  const Sound = (() => {
    let ac = null;
    let out = null;
    let noiseBuf = null;
    let muted = store.get('muted', false) === true;
    const VOLUME = 0.6;

    function unlock() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        out = ac.createGain();
        out.gain.value = muted ? 0 : VOLUME;
        out.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.5), ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume();
    }

    function envelope(gain, t, vol, dur) {
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }

    function tone(type, f0, f1, dur, vol, delay = 0) {
      if (!ac || muted) return;
      const t = ac.currentTime + delay;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
      envelope(gain, t, vol, dur);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.03);
    }

    function noise(f0, f1, dur, vol, q, delay = 0) {
      if (!ac || muted) return;
      const t = ac.currentTime + delay;
      const src = ac.createBufferSource();
      const filter = ac.createBiquadFilter();
      const gain = ac.createGain();
      src.buffer = noiseBuf;
      filter.type = 'bandpass';
      filter.Q.value = q;
      filter.frequency.setValueAtTime(f0, t);
      filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
      envelope(gain, t, vol, dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      src.start(t);
      src.stop(t + dur + 0.03);
    }

    return {
      unlock,
      isMuted: () => muted,
      setMuted(m) {
        muted = m;
        store.set('muted', m);
        if (out) out.gain.value = m ? 0 : VOLUME;
      },
      flap() { noise(700, 2400, 0.11, 0.45, 1.4); },
      point() { tone('square', 988, 988, 0.07, 0.07); tone('square', 1319, 1319, 0.16, 0.07, 0.07); },
      hit() { noise(500, 90, 0.2, 0.9, 0.7); tone('triangle', 190, 55, 0.22, 0.5); },
      fall() { tone('sine', 620, 130, 0.5, 0.18); },
      swoosh() { noise(250, 1600, 0.28, 0.3, 0.8); },
      best() { [784, 988, 1175, 1568].forEach((f, i) => tone('triangle', f, f, 0.16, 0.16, i * 0.09)); },
      click() { tone('sine', 520, 780, 0.08, 0.12); },
    };
  })();

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------
  const stage = $('stage');
  const canvas = $('game');
  const ctx = canvas.getContext('2d', { alpha: false });
  const scoreEl = $('score');
  const nameInput = $('name');
  const boardRows = Array.from(document.querySelectorAll('#board li'));
  const screens = {
    title: $('screen-title'),
    ready: $('screen-ready'),
    pause: $('screen-pause'),
    over: $('screen-over'),
    error: $('screen-error'),
  };
  const overScoreEl = $('over-score');
  const overBestEl = $('over-best');
  const overBadgeEl = $('over-badge');
  const overRankEl = $('over-rank');
  const btnMute = $('btn-mute');

  // ---------------------------------------------------------------------------
  // Assets
  // ---------------------------------------------------------------------------
  const IMG = {};
  const ASSETS = {
    bird: 'images/bird-flap.png',
    pipeTop: 'images/pipetop-sheet0.png',
    pipeBottom: 'images/pipebottom-sheet0.png',
    grass: 'images/tiledbackground2.png',
    checker: 'images/tiledbackground.png',
  };

  function loadImages() {
    return Promise.all(Object.entries(ASSETS).map(([key, src]) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { IMG[key] = img; resolve(); };
      img.onerror = () => reject(new Error('Could not load ' + src));
      img.src = src;
    })));
  }

  // ---------------------------------------------------------------------------
  // Background: procedural parallax layers. One shared geometry, two palettes,
  // so the day -> night crossfade looks like the light changing.
  // ---------------------------------------------------------------------------
  const PALETTE = {
    day: {
      skyTop: '#4fc0fa', skyBottom: '#a8e4ff',
      cloud: 'rgba(255,255,255,0.95)',
      bank: '#ffffff',
      city: '#d8d8d8', cityTop: '#cdcdcd', window: '#c6c6c6', windowLit: '#c6c6c6',
      bush: '#93dd83', bushDark: '#7ccf6e',
      tint: null, groundBelow: '#ff9900',
      page: [42, 134, 194],
    },
    night: {
      skyTop: '#050c26', skyBottom: '#2b3c78',
      cloud: 'rgba(112,131,184,0.35)',
      bank: '#25376a',
      city: '#18213f', cityTop: '#121a33', window: '#222d52', windowLit: '#ffd66b',
      bush: '#1b4d36', bushDark: '#153f2c',
      tint: 'rgba(8,18,60,0.5)', groundBelow: '#8a5214',
      page: [6, 11, 30],
    },
  };
  const THEMES = ['day', 'night'];

  const SCENE = (() => {
    const r = seededRandom(1955);
    const clouds = [];
    for (let i = 0; i < 4; i++) clouds.push({ x: i * 200 + 40 + r() * 110, y: 40 + r() * 100, s: 0.75 + r() * 0.5 });
    const puffs = [];
    for (let x = 0; x < 640; x += 34 + r() * 30) puffs.push({ x, y: 70 + r() * 28, r: 28 + r() * 26 });
    const towers = [];
    for (let x = 0; x < 690;) {
      const w = 22 + Math.floor(r() * 34);
      const h = 40 + Math.floor(r() * 88);
      const kind = ['flat', 'slantL', 'slantR', 'step', 'antenna'][Math.floor(r() * 5)];
      const lit = [];
      for (let i = 0; i < 97; i++) lit.push(r() < 0.38);
      towers.push({ x, w, h, kind, lit });
      x += w + Math.floor(r() * 9) - 1;
    }
    const bumps = [];
    for (let x = 0; x < 480; x += 14 + r() * 18) bumps.push({ x, y: 30 + r() * 5, r: 11 + r() * 12 });
    const stars = [];
    for (let i = 0; i < 90; i++) {
      stars.push({ x: r() * W, y: r() * 300, size: r() < 0.2 ? 2 : 1, phase: r() * TAU, speed: 1 + r() * 2.5 });
    }
    return { clouds, puffs, towers, bumps, stars };
  })();

  // Each layer is a horizontally tiling strip, drawn in its own local coordinates.
  const LAYERS = [
    { key: 'clouds', tw: 800, y: 30, h: 200, parallax: 0.05, drift: 7, draw: drawCloudLayer },
    { key: 'bank', tw: 640, y: 290, h: GROUND_Y - 290, parallax: 0.12, draw: drawBankLayer },
    { key: 'city', tw: 720, y: 296, h: GROUND_Y - 296, parallax: 0.28, draw: drawCityLayer },
    { key: 'bushes', tw: 480, y: 410, h: GROUND_Y - 410, parallax: 0.55, draw: drawBushLayer },
  ];

  function wrapped(tw, x, w, fn) {
    fn(x);
    if (x + w > tw) fn(x - tw);
    if (x < 0) fn(x + tw);
  }

  function circle(g, x, y, r) {
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, TAU);
  }

  function drawCloudLayer(g, P, L) {
    g.fillStyle = P.cloud;
    for (const c of SCENE.clouds) {
      wrapped(L.tw, c.x - 40 * c.s, 80 * c.s, (x0) => {
        const x = x0 + 40 * c.s;
        const s = c.s;
        g.beginPath();
        circle(g, x - 28 * s, c.y + 4 * s, 14 * s);
        circle(g, x - 6 * s, c.y - 6 * s, 22 * s);
        circle(g, x + 18 * s, c.y, 18 * s);
        circle(g, x + 36 * s, c.y + 8 * s, 10 * s);
        g.rect(x - 28 * s, c.y + 4 * s, 64 * s, 14 * s);
        g.fill();
      });
    }
  }

  function drawBankLayer(g, P, L) {
    g.fillStyle = P.bank;
    g.beginPath();
    for (const p of SCENE.puffs) wrapped(L.tw, p.x - p.r, p.r * 2, (x) => circle(g, x + p.r, p.y, p.r));
    g.rect(0, 92, L.tw, L.h - 92);
    g.fill();
  }

  function drawCityLayer(g, P, L) {
    for (const t of SCENE.towers) {
      wrapped(L.tw, t.x, t.w, (x) => {
        const top = L.h - t.h;
        g.fillStyle = P.city;
        g.beginPath();
        if (t.kind === 'slantL') {
          g.moveTo(x, top - 12); g.lineTo(x + t.w, top); g.lineTo(x + t.w, L.h); g.lineTo(x, L.h);
        } else if (t.kind === 'slantR') {
          g.moveTo(x, top); g.lineTo(x + t.w, top - 12); g.lineTo(x + t.w, L.h); g.lineTo(x, L.h);
        } else {
          g.rect(x, top, t.w, t.h);
        }
        g.fill();
        g.fillStyle = P.cityTop;
        if (t.kind === 'step') g.fillRect(x + t.w * 0.22, top - 10, t.w * 0.56, 10);
        if (t.kind === 'antenna') {
          g.fillRect(x + t.w / 2 - 1, top - 18, 2, 18);
          g.fillRect(x + t.w / 2 - 4, top - 6, 8, 6);
        }
        // windows
        const cols = Math.floor((t.w - 8) / 7);
        const rows = Math.floor((t.h - 12) / 9);
        const x0 = x + (t.w - (cols * 7 - 3)) / 2;
        let i = 0;
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++, i++) {
            g.fillStyle = t.lit[i % t.lit.length] ? P.windowLit : P.window;
            g.fillRect(x0 + col * 7, top + 7 + row * 9, 4, 5);
          }
        }
      });
    }
  }

  function drawBushLayer(g, P, L) {
    g.fillStyle = P.bushDark;
    g.beginPath();
    for (const b of SCENE.bumps) wrapped(L.tw, b.x - b.r, b.r * 2, (x) => circle(g, x + b.r + 5, b.y + 3, b.r));
    g.fill();
    g.fillStyle = P.bush;
    g.beginPath();
    for (const b of SCENE.bumps) wrapped(L.tw, b.x - b.r, b.r * 2, (x) => circle(g, x + b.r, b.y, b.r));
    g.rect(0, 30, L.tw, L.h - 30);
    g.fill();
  }

  // Pre-rendered pieces, rebuilt when the device-pixel scale changes.
  const art = { day: {}, night: {} };
  let artScale = 0;

  function tinted(src, color) {
    const c = makeCanvas(src.width, src.height);
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    if (color) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = color;
      g.fillRect(0, 0, c.width, c.height);
    }
    return c;
  }

  function tileStrip(img, count) {
    const c = makeCanvas(img.width * count, img.height);
    const g = c.getContext('2d');
    for (let i = 0; i < count; i++) g.drawImage(img, i * img.width, 0);
    return c;
  }

  function buildArt() {
    const res = clamp(scale, 1, 3);
    artScale = scale;
    const grass = tileStrip(IMG.grass, Math.ceil((W + 2 * IMG.grass.width) / IMG.grass.width) + 1);
    const checker = tileStrip(IMG.checker, Math.ceil((W + 2 * IMG.checker.width) / IMG.checker.width) + 1);
    for (const theme of THEMES) {
      const P = PALETTE[theme];
      const A = art[theme];
      for (const L of LAYERS) {
        const c = makeCanvas(L.tw * res, L.h * res);
        const g = c.getContext('2d');
        g.scale(c.width / L.tw, c.height / L.h);
        L.draw(g, P, L);
        A[L.key] = c;
      }
      A.pipeTop = tinted(IMG.pipeTop, P.tint);
      A.pipeBottom = tinted(IMG.pipeBottom, P.tint);
      A.grass = tinted(grass, P.tint);
      A.checker = tinted(checker, P.tint);
      const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
      sky.addColorStop(0, P.skyTop);
      sky.addColorStop(1, P.skyBottom);
      A.sky = sky;
    }
    art.moon = buildMoon(res);
  }

  function buildMoon(res) {
    const R = 20;
    const size = 120;
    const c = makeCanvas(size * res, size * res);
    const g = c.getContext('2d');
    g.scale(res, res);
    const m = size / 2;
    const glow = g.createRadialGradient(m, m, R * 0.6, m, m, m);
    glow.addColorStop(0, 'rgba(255,240,200,0.4)');
    glow.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);
    g.fillStyle = '#fff4d6';
    g.beginPath(); circle(g, m, m, R); g.fill();
    g.fillStyle = 'rgba(205,188,140,0.55)';
    g.beginPath();
    circle(g, m - 7, m - 5, 5);
    circle(g, m + 6, m + 6, 3.5);
    circle(g, m + 8, m - 8, 2.5);
    circle(g, m - 4, m + 10, 2);
    g.fill();
    return { canvas: c, size };
  }

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------
  let mode = 'loading';    // title | ready | playing | paused | dying | over
  let time = 0;
  let modeTime = 0;        // seconds since the current mode began
  let scroll = 0;          // distance the world has scrolled (drives parallax)
  let score = 0;
  let pipes = [];
  let ghosts = [];         // last run's pipes, fading out
  let theme = 0;           // 0 = day, 1 = night (crossfade in between)
  let themeTarget = 0;
  let flash = 0;
  let shake = 0;
  let fallSoundIn = -1;

  let panelShown = false;
  let panelAt = 0;
  let countUp = 0;
  let countDone = false;
  let lastResult = null;

  let board = loadBoard();

  const bird = {
    x: TITLE_BIRD.x,
    y: TITLE_BIRD.y,
    baseY: TITLE_BIRD.y,
    vy: 0,
    angle: 0,
    wing: 0,
    boost: 0,
    frame: WING_MID,
  };

  // ---------------------------------------------------------------------------
  // Leaderboard (stored in this browser)
  // ---------------------------------------------------------------------------
  function loadBoard() {
    const raw = store.get('board', []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((e) => e && typeof e.name === 'string' && Number.isFinite(e.score) && e.score > 0)
      .map((e) => ({ name: e.name.slice(0, 12), score: Math.floor(e.score), at: Number(e.at) || 0 }))
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .slice(0, BOARD_SIZE);
  }

  function cleanName(s) {
    return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 12);
  }

  function playerName() {
    return cleanName(nameInput.value) || 'Player';
  }

  function recordScore(points) {
    const prevBest = board.length ? board[0].score : 0;
    let rank = -1;
    if (points > 0) {
      const entry = { name: playerName(), score: points, at: Date.now() };
      // A tie doesn't push an older score down: you have to beat it.
      const list = board.concat(entry).sort((a, b) => b.score - a.score || a.at - b.at);
      rank = list.indexOf(entry);
      if (rank >= BOARD_SIZE) rank = -1;
      board = list.slice(0, BOARD_SIZE);
      store.set('board', board);
    }
    return { prevBest, best: Math.max(prevBest, points), isBest: points > prevBest, rank };
  }

  function renderBoard(freshRank) {
    boardRows.forEach((li, i) => {
      const e = board[i];
      li.classList.toggle('empty', !e);
      li.classList.remove('fresh');
      if (i === freshRank) {
        void li.offsetWidth; // restart the highlight animation
        li.classList.add('fresh');
      }
      li.querySelector('.name').textContent = e ? e.name : '---';
      li.querySelector('.pts').textContent = e ? String(e.score) : '';
    });
  }

  // ---------------------------------------------------------------------------
  // Flow between screens
  // ---------------------------------------------------------------------------
  function setMode(m) {
    mode = m;
    modeTime = 0;
    stage.dataset.mode = m;
  }

  function showScreen(name) {
    for (const [key, el] of Object.entries(screens)) el.classList.toggle('active', key === name);
  }

  function showScore(on) {
    scoreEl.classList.toggle('show', on);
  }

  function retirePipes() {
    for (const p of pipes) ghosts.push({ x: p.x, gapTop: p.gapTop, fade: 1 });
    pipes = [];
  }

  function toTitle() {
    retirePipes();
    setMode('title');
    showScreen('title');
    showScore(false);
    renderBoard(-1);
  }

  function toReady() {
    retirePipes();
    score = 0;
    scoreEl.textContent = '0';
    bird.vy = 0;
    themeTarget = 0;
    panelShown = false;
    setMode('ready');
    showScreen('ready');
    showScore(true);
    renderBoard(-1);
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }

  function startRun() {
    setMode('playing');
    showScreen(null);
    spawnPipe(FIRST_PIPE_X);
    flap();
  }

  function pause() {
    if (mode !== 'playing') return;
    setMode('paused');
    showScreen('pause');
  }

  function resume() {
    if (mode !== 'paused') return;
    mode = 'playing';
    stage.dataset.mode = 'playing';
    showScreen(null);
  }

  function flap() {
    bird.vy = FLAP_VELOCITY;
    bird.wing = 0;          // start on the up-stroke...
    bird.boost = 0.28;      // ...and beat the wings hard for a moment
    Sound.flap();
  }

  function addPoint() {
    score++;
    scoreEl.textContent = String(score);
    scoreEl.classList.remove('pop');
    void scoreEl.offsetWidth;
    scoreEl.classList.add('pop');
    themeTarget = Math.floor(score / NIGHT_EVERY) % 2;
    Sound.point();
  }

  function crash(onGround) {
    flash = 1;
    shake = REDUCED_MOTION ? 0 : 0.3;
    Sound.hit();
    if (onGround) {
      bird.y = Math.min(bird.y, GROUND_Y - BIRD_R);
      finishRun();
    } else {
      // Knocked out of the air: drop straight down onto the ground.
      setMode('dying');
      bird.vy = Math.max(bird.vy, 0);
      fallSoundIn = 0.16;
    }
  }

  function finishRun() {
    setMode('over');
    panelShown = false;
    lastResult = recordScore(score);
    renderBoard(lastResult.rank);
  }

  function showPanel() {
    const r = lastResult;
    panelShown = true;
    panelAt = time;
    countUp = 0;
    countDone = false;
    overScoreEl.textContent = '0';
    overBestEl.textContent = String(r.prevBest);
    overBadgeEl.classList.remove('show');

    let note = '';
    if (r.rank >= 0) note = r.rank === 0 ? '#1 on the board!' : `#${r.rank + 1} on the board`;
    else if (score === 0) note = 'Tap to flap. You got this!';
    else if (board.length >= BOARD_SIZE) note = `Beat ${board[BOARD_SIZE - 1].score} to reach the top 3`;
    overRankEl.textContent = note;
    overRankEl.className = 'rank-note' + (r.rank >= 0 ? ' r' + (r.rank + 1) : '');

    showScore(false);
    showScreen('over');
    Sound.swoosh();
  }

  function canRestart() {
    return mode === 'over' && panelShown && time - panelAt > 0.45;
  }

  // ---------------------------------------------------------------------------
  // Pipes + collisions
  // ---------------------------------------------------------------------------
  function spawnPipe(x) {
    const last = pipes.length ? pipes[pipes.length - 1].gapTop : (GAP_TOP_MIN + GAP_TOP_MAX) / 2;
    const lo = Math.max(GAP_TOP_MIN, last - GAP_MAX_STEP);
    const hi = Math.min(GAP_TOP_MAX, last + GAP_MAX_STEP);
    pipes.push({ x, gapTop: Math.round(lo + Math.random() * (hi - lo)), scored: false });
  }

  function circleHitsRect(cx, cy, r, x, y, w, h) {
    const nx = clamp(cx, x, x + w);
    const ny = clamp(cy, y, y + h);
    const dx = cx - nx;
    const dy = cy - ny;
    return dx * dx + dy * dy < r * r;
  }

  function hitsPipe(p) {
    const { x: bx, y: by } = bird;
    if (bx + BIRD_R < p.x || bx - BIRD_R > p.x + PIPE_W) return false;
    const top = p.gapTop;
    const bottom = p.gapTop + GAP;
    return circleHitsRect(bx, by, BIRD_R, p.x, top - LIP_H, PIPE_W, LIP_H)
      || circleHitsRect(bx, by, BIRD_R, p.x + BODY_X, -1e4, BODY_W, 1e4 + top - LIP_H)
      || circleHitsRect(bx, by, BIRD_R, p.x, bottom, PIPE_W, LIP_H)
      || circleHitsRect(bx, by, BIRD_R, p.x + BODY_X, bottom + LIP_H, BODY_W, 1e4);
  }

  // ---------------------------------------------------------------------------
  // Update
  // ---------------------------------------------------------------------------
  function stepPlaying(h) {
    scroll += SCROLL_SPEED * h;
    bird.vy = Math.min(bird.vy + GRAVITY * h, MAX_FALL);
    bird.y += bird.vy * h;
    if (bird.y < CEILING_Y) {
      bird.y = CEILING_Y;
      bird.vy = Math.max(bird.vy, 0);
    }

    for (const p of pipes) {
      p.x -= SCROLL_SPEED * h;
      if (!p.scored && p.x + PIPE_W / 2 < bird.x) {
        p.scored = true;
        addPoint();
      }
    }
    if (pipes.length && pipes[0].x < -PIPE_W - 20) pipes.shift();
    const last = pipes[pipes.length - 1];
    if (!last) spawnPipe(FIRST_PIPE_X);
    else if (last.x + PIPE_SPACING <= W + 20) spawnPipe(last.x + PIPE_SPACING);

    if (bird.y + BIRD_R >= GROUND_Y) {
      crash(true);
      return;
    }
    for (const p of pipes) {
      if (hitsPipe(p)) {
        crash(false);
        return;
      }
    }
  }

  function stepDying(h) {
    bird.vy = Math.min(bird.vy + GRAVITY * h, MAX_FALL);
    bird.y += bird.vy * h;
    if (bird.y >= BIRD_REST_Y) {
      bird.y = BIRD_REST_Y;
      finishRun();
    }
  }

  function updateBirdPose(dt) {
    const b = bird;
    // Tilt: snap nose-up on a flap, then tip over into a dive as speed builds.
    let target;
    if (mode === 'playing') target = b.vy < 0 ? -25 : Math.min(90, -25 + Math.max(0, b.vy - 180) * 0.15);
    else if (mode === 'dying' || mode === 'over') target = 90;
    else target = 0;
    const rate = target < b.angle ? 16 : (mode === 'playing' ? 5 : 8);
    b.angle += (target - b.angle) * Math.min(1, dt * rate);

    // Wings: always beating while alive; they freeze when it crashes or dives.
    b.boost = Math.max(0, b.boost - dt);
    if (mode === 'dying' || mode === 'over' || (mode === 'playing' && b.angle > 55 && b.boost === 0)) {
      b.frame = WING_MID;
      return;
    }
    const fps = b.boost > 0 ? 20 : (mode === 'playing' ? 11 : 9);
    b.wing += dt * fps;
    b.frame = WING_CYCLE[Math.floor(b.wing) % WING_CYCLE.length];
  }

  function update(dt) {
    time += dt;
    modeTime += dt;

    if (mode === 'title') themeTarget = Math.floor(modeTime / TITLE_THEME_CYCLE) % 2;
    if (theme !== themeTarget) {
      const stepT = dt / THEME_FADE;
      theme = themeTarget > theme ? Math.min(themeTarget, theme + stepT) : Math.max(themeTarget, theme - stepT);
      syncPageColor();
    }
    flash = Math.max(0, flash - dt * 3.5);
    shake = Math.max(0, shake - dt);

    if (mode === 'paused' || mode === 'loading') return;

    if (fallSoundIn > 0) {
      fallSoundIn -= dt;
      if (fallSoundIn <= 0) Sound.fall();
    }

    const scrolling = mode === 'title' || mode === 'ready' || mode === 'playing';
    for (const gp of ghosts) {
      if (scrolling) gp.x -= SCROLL_SPEED * dt;
      gp.fade -= dt * 3;
    }
    ghosts = ghosts.filter((gp) => gp.fade > 0);

    if (mode === 'title' || mode === 'ready') {
      scroll += SCROLL_SPEED * dt;
      const home = mode === 'title' ? TITLE_BIRD : READY_BIRD;
      const k = Math.min(1, dt * 5);
      bird.x += (home.x - bird.x) * k;
      bird.baseY += (home.y - bird.baseY) * k;
      bird.y = bird.baseY + Math.sin(time * 3.2) * 6;
      bird.vy = 0;
    } else if (mode === 'playing' || mode === 'dying') {
      const n = Math.max(1, Math.ceil(dt / STEP));
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        if (mode === 'playing') stepPlaying(h);
        else if (mode === 'dying') stepDying(h);
        else break;
      }
    } else if (mode === 'over') {
      bird.y += (BIRD_REST_Y - bird.y) * Math.min(1, dt * 10);
      if (!panelShown && modeTime > 0.55) showPanel();
      if (panelShown && !countDone) {
        countUp += dt;
        const shown = Math.min(score, Math.floor(countUp * Math.max(14, score / 0.8)));
        overScoreEl.textContent = String(shown);
        if (shown >= score) {
          countDone = true;
          if (lastResult.isBest) {
            overBestEl.textContent = String(score);
            overBadgeEl.classList.add('show');
            Sound.best();
          }
        }
      }
    }
    if (mode !== 'title' && mode !== 'ready') bird.baseY = bird.y;

    updateBirdPose(dt);
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  let scale = 1;     // device pixels per world unit

  const snap = (v) => Math.round(v * scale) / scale;

  // Draw something once in the day palette and once in the night palette,
  // blended by the current theme value.
  function themed(g, fn) {
    if (theme < 1) { g.globalAlpha = 1; fn(art.day, PALETTE.day, 1); }
    if (theme > 0) { g.globalAlpha = theme; fn(art.night, PALETTE.night, theme); }
    g.globalAlpha = 1;
  }

  function drawStrip(g, img, tw, y, h, offset) {
    let x = snap(-mod(offset, tw)) - tw;
    for (; x < W + 20; x += tw) {
      if (x + tw > -20) g.drawImage(img, x, y, tw, h);
    }
  }

  function drawNightSky(g, alpha) {
    for (const s of SCENE.stars) {
      g.globalAlpha = alpha * (0.55 + 0.45 * Math.sin(time * s.speed + s.phase));
      g.fillStyle = '#fff';
      g.fillRect(mod(s.x - scroll * 0.01, W), s.y, s.size, s.size);
    }
    g.globalAlpha = alpha;
    const m = art.moon;
    g.drawImage(m.canvas, 76 - m.size / 2, 128 - m.size / 2, m.size, m.size);
    g.globalAlpha = 1;
  }

  function drawPipe(g, A, p) {
    const x = snap(p.x);
    const top = p.gapTop;
    const bottom = p.gapTop + GAP;
    // shaft (any row of the sprite's shaft, stretched) + lip, for both pipes
    g.drawImage(A.pipeTop, 0, 290, PIPE_W, 20, x, -30, PIPE_W, top - LIP_H + 30);
    g.drawImage(A.pipeTop, 0, 549, PIPE_W, LIP_H, x, top - LIP_H, PIPE_W, LIP_H);
    g.drawImage(A.pipeBottom, 0, 14, PIPE_W, LIP_H, x, bottom, PIPE_W, LIP_H);
    g.drawImage(A.pipeBottom, 0, 290, PIPE_W, 20, x, bottom + LIP_H, PIPE_W, GROUND_Y - bottom - LIP_H);
  }

  function drawGround(g, A, P) {
    const gw = IMG.grass.width;
    const cw = IMG.checker.width;
    const gh = IMG.grass.height;
    const ch = IMG.checker.height;
    g.drawImage(A.grass, snap(-mod(scroll, gw)) - gw, GROUND_Y, A.grass.width, gh);
    g.drawImage(A.checker, snap(-mod(scroll, cw)) - cw, GROUND_Y + gh, A.checker.width, ch);
    g.fillStyle = P.groundBelow;
    g.fillRect(-20, GROUND_Y + gh + ch, W + 40, 40);
  }

  function drawBird(g) {
    const b = bird;
    g.save();
    g.translate(snap(b.x), snap(b.y));
    g.rotate((b.angle * Math.PI) / 180);
    g.imageSmoothingEnabled = false;
    g.drawImage(IMG.bird, b.frame * BIRD_FRAME_W, 0, BIRD_FRAME_W, BIRD_FRAME_H,
      -BIRD_ANCHOR_X, -BIRD_ANCHOR_Y, BIRD_FRAME_W, BIRD_FRAME_H);
    g.restore();
  }

  function render() {
    const g = ctx;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.imageSmoothingEnabled = true;
    if (shake > 0) {
      const m = 16 * shake;
      g.translate(snap((Math.random() - 0.5) * m), snap((Math.random() - 0.5) * m));
    }

    themed(g, (A) => {
      g.fillStyle = A.sky;
      g.fillRect(-20, -20, W + 40, GROUND_Y + 40);
    });
    if (theme > 0) drawNightSky(g, theme);

    for (const L of LAYERS) {
      const offset = scroll * L.parallax + time * (L.drift || 0);
      themed(g, (A) => drawStrip(g, A[L.key], L.tw, L.y, L.h, offset));
    }

    themed(g, (A, P, alpha) => {
      for (const p of ghosts) {
        g.globalAlpha = alpha * p.fade;
        drawPipe(g, A, p);
      }
      g.globalAlpha = alpha;
      for (const p of pipes) drawPipe(g, A, p);
    });

    g.imageSmoothingEnabled = false;
    themed(g, (A, P) => drawGround(g, A, P));

    drawBird(g);

    if (flash > 0) {
      g.globalAlpha = flash * (REDUCED_MOTION ? 0.3 : 0.85);
      g.fillStyle = '#fff';
      g.fillRect(-20, -20, W + 40, H + 40);
      g.globalAlpha = 1;
    }
  }

  const mixColor = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;

  // The page around the game follows the day/night look. When the game fills the
  // width (phones), the sky continues above it and the ground below it.
  function syncPageColor() {
    const body = document.body.style;
    if (stage.classList.contains('flush')) {
      body.backgroundColor = mixColor([255, 153, 0], [138, 82, 20], theme);
      body.backgroundImage = `linear-gradient(${mixColor([79, 192, 250], [5, 12, 38], theme)} 50%, transparent 50%)`;
    } else {
      body.backgroundColor = mixColor(PALETTE.day.page, PALETTE.night.page, theme);
      body.backgroundImage = '';
    }
  }

  // ---------------------------------------------------------------------------
  // Fit the 400x500 stage to the window, keeping the canvas pixel-sharp
  // ---------------------------------------------------------------------------
  function fit() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const roomy = vw > W * 1.15 && vh > H * 1.1;
    const s = Math.min(vw / W, vh / H) * (roomy ? 0.94 : 1);
    stage.style.transform = `scale(${s})`;
    stage.style.left = Math.round((vw - W * s) / 2) + 'px';
    stage.style.top = Math.round((vh - H * s) / 2) + 'px';
    stage.classList.toggle('flush', !roomy);
    syncPageColor();

    const dpr = window.devicePixelRatio || 1;
    const px = Math.min(4, s * dpr);
    canvas.width = Math.round(W * px);
    canvas.height = Math.round(H * px);
    scale = canvas.width / W;
    if (IMG.bird && Math.abs(scale - artScale) > 0.01) buildArt();
  }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------
  function press() {
    Sound.unlock();
    switch (mode) {
      case 'title': Sound.click(); toReady(); break;
      case 'ready': startRun(); break;
      case 'playing': flap(); break;
      case 'paused': resume(); break;
      case 'over': if (canRestart()) toReady(); break;
      default: break;
    }
  }

  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    if (e.target.closest('button, input, label')) return;
    e.preventDefault();
    if (document.activeElement === nameInput) nameInput.blur();
    press();
  });

  window.addEventListener('keydown', (e) => {
    const typing = document.activeElement === nameInput;
    if (typing) {
      if (e.key === 'Enter') {
        e.preventDefault();
        nameInput.blur();
        if (mode === 'title') press();
      } else if (e.key === 'Escape') {
        nameInput.blur();
      }
      return;
    }
    // Let a keyboard-focused button handle its own Space/Enter.
    if (document.activeElement && document.activeElement.tagName === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;

    switch (e.code) {
      case 'Space':
      case 'ArrowUp':
      case 'KeyW':
      case 'Enter':
      case 'NumpadEnter':
        e.preventDefault();
        if (!e.repeat) press();
        break;
      case 'KeyP':
        if (mode === 'playing') pause();
        else if (mode === 'paused') resume();
        break;
      case 'Escape':
        if (mode === 'playing') pause();
        else if (mode === 'paused') resume();
        else if (mode === 'ready' || canRestart()) toTitle();
        break;
      case 'KeyM':
        toggleMute();
        break;
      default:
        break;
    }
  });

  function onButton(id, fn) {
    $(id).addEventListener('click', (e) => {
      Sound.unlock();
      e.currentTarget.blur();
      fn();
    });
  }

  onButton('btn-play', () => { if (mode === 'title') { Sound.click(); toReady(); } });
  onButton('btn-again', () => { if (canRestart()) { Sound.click(); toReady(); } });
  onButton('btn-menu', () => { if (canRestart()) { Sound.click(); toTitle(); } });
  onButton('btn-pause', () => { if (mode === 'playing') pause(); else if (mode === 'paused') resume(); });
  onButton('btn-mute', toggleMute);

  function toggleMute() {
    Sound.setMuted(!Sound.isMuted());
    syncMuteButton();
  }

  function syncMuteButton() {
    const m = Sound.isMuted();
    btnMute.setAttribute('aria-pressed', String(m));
    btnMute.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
  }

  nameInput.value = cleanName(store.get('name', ''));
  nameInput.addEventListener('input', () => store.set('name', cleanName(nameInput.value)));
  nameInput.addEventListener('blur', () => { nameInput.value = cleanName(nameInput.value); });

  // Pause automatically when the tab or window loses focus mid-run.
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  window.addEventListener('blur', pause);

  let fitQueued = false;
  window.addEventListener('resize', () => {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(() => { fitQueued = false; fit(); });
  });

  // ---------------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------------
  let lastFrame = 0;
  function frame(now) {
    const dt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  fit();
  syncMuteButton();
  renderBoard(-1);
  loadImages()
    .then(() => {
      buildArt();
      toTitle();
      requestAnimationFrame(frame);
    })
    .catch((err) => {
      stage.dataset.mode = 'error';
      $('error-text').textContent = err.message + '. Check that the images folder sits next to index.html.';
      showScreen('error');
    });

  // Debug/testing handle (harmless in normal play).
  window.flappyBirdie = {
    get mode() { return mode; },
    get score() { return score; },
    get theme() { return theme; },
    get bird() { return { ...bird }; },
    get pipes() { return pipes.map((p) => ({ ...p })); },
    get board() { return board.map((e) => ({ ...e })); },
  };
})();
