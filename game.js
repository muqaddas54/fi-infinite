/* Fi Infinite - GameSnacks build. Canvas only, no network, no web storage. */
(function () {
  'use strict';
  var LV = window.Levels;

  /* ---------- GameSnacks SDK (stand-in used only when testing outside GameSnacks) ---------- */
  function makeMock() {
    var store = {};
    return {
      ad: {
        break: function (o) {
          if (o.type === 'reward') {
            setTimeout(function () {
              if (o.beforeReward) o.beforeReward(function () {
                if (o.beforeAd) o.beforeAd();
                setTimeout(function () {
                  if (o.adViewed) o.adViewed();
                  if (o.afterAd) o.afterAd();
                  if (o.adBreakDone) o.adBreakDone({});
                }, 700);
              });
              else if (o.adBreakDone) o.adBreakDone({});
            }, 300);
          } else {
            if (o.beforeAd) o.beforeAd();
            setTimeout(function () {
              if (o.afterAd) o.afterAd();
              if (o.adBreakDone) o.adBreakDone({});
            }, 500);
          }
        }
      },
      audio: { isEnabled: true, subscribe: function () {} },
      game: {
        firstFrameReady: function () {}, ready: function () {}, gameOver: function () {},
        levelComplete: function () {}, onPause: function () {}, onResume: function () {}
      },
      score: { update: function () {} },
      storage: {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
        setItem: function (k, v) { store[k] = String(v); },
        removeItem: function (k) { delete store[k]; },
        clear: function () { store = {}; }
      }
    };
  }
  var GS = window.GameSnacks || (window.GameSnacks = makeMock());

  /* ---------- Constants ---------- */
  var FONT = "'Nunito','Quicksand','Varela Round','Trebuchet MS','Segoe UI',system-ui,-apple-system,sans-serif";
  var BG_TOP = '#2b2052', BG_MID = '#5a3a8c', BG_BOT = '#a867b5';
  var ACCENT = '#ff8fc0', INK = '#3a1f5c', TEXT = '#fff4fb', MUTED = '#e2cdf2';
  var PLUM = '#4a2358';
  var SP = 1.3; // vertical spacing between bunnies in a tube (room for ears)
  // Soft candy pastels, still easy to tell apart
  var COLORS = ['#ff7a96', '#ffa45e', '#ffdc5e', '#aee465', '#4fd6a2', '#52d9e6',
                '#66aaff', '#8585ff', '#bf8cff', '#ff6fcb', '#c08f6a', '#fff3fa'];
  var deco = [];

  /* ---------- State ---------- */
  var cv = document.getElementById('c');
  var ctx = cv.getContext('2d');
  var W = 0, H = 0, dpr = 1;
  var save = { v: 1, level: 1, best: 1, score: 0, solved: 0 };
  var canSave = false;
  var level = 1, P = null, cap = 4, tubes = [];
  var hist = [], moves = 0, selected = -1, cursor = 0, kbd = false;
  var state = 'loading'; // loading | play | won
  var extraUsed = false, rewardAvail = false, rewardShow = null, rewardToken = 0, rewardViewed = false;
  var anim = null, parts = [], dirty = true, paused = false, adBusy = false, adActive = false;
  var stuck = false, stuckReported = false;
  var lay = null, btns = [], winBtn = null;
  var inset = { t: 0, r: 0, b: 0, l: 0 };
  function readInsets() { // notch / home-indicator safe areas
    try {
      var p = document.createElement('div');
      p.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
      document.body.appendChild(p);
      var cs = getComputedStyle(p);
      inset = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
      document.body.removeChild(p);
    } catch (e) {}
  }
  var lastT = 0, winAt = 0, wonGain = 0;
  var cache = null; // pre-generated next level

  /* ---------- Storage ---------- */
  function sget(k) {
    try { return Promise.resolve(GS.storage.getItem(k)); } catch (e) { return Promise.resolve(null); }
  }
  function persist() {
    if (!canSave) return;
    try { GS.storage.setItem('save', JSON.stringify(save)); } catch (e) {}
  }

  /* ---------- Audio (synthesised, no files) ---------- */
  var AC = null;
  function audioOn() {
    var a = GS.audio, e;
    try { e = typeof a.isEnabled === 'function' ? a.isEnabled() : a.isEnabled; } catch (x) { e = true; }
    return e !== false && !adActive;
  }
  function audioInit() {
    if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
    try { var C = window.AudioContext || window.webkitAudioContext; if (C) AC = new C(); } catch (e) {}
  }
  function tone(f, d, type, v, f2, delay) {
    if (!AC || !audioOn()) return;
    var t = AC.currentTime + (delay || 0);
    var o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(v || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(AC.destination);
    o.start(t); o.stop(t + d + 0.03);
  }
  function sfx(n) {
    if (n === 'pick') tone(520, 0.08, 'sine', 0.1, 700);
    else if (n === 'drop') tone(420, 0.1, 'sine', 0.1, 300);
    else if (n === 'bad') tone(160, 0.14, 'square', 0.05, 110);
    else if (n === 'tube') tone(660, 0.12, 'triangle', 0.1, 990);
    else if (n === 'win') { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.12, 0, i * 0.09); }); }
  }
  try { GS.audio.subscribe(function () {}); } catch (e) {}

  /* ---------- Rules ---------- */
  function canMove(a, b) {
    if (a === b || a < 0 || b < 0) return false;
    var s = tubes[a], d = tubes[b];
    if (!s.length || d.length >= cap) return false;
    if (!d.length) return true;
    return d[d.length - 1].c === s[s.length - 1].c;
  }
  function monoFull(t) {
    if (t.length !== cap) return false;
    for (var i = 1; i < t.length; i++) if (t[i].c !== t[0].c) return false;
    return true;
  }
  function solvedNow() {
    for (var i = 0; i < tubes.length; i++) if (tubes[i].length && !monoFull(tubes[i])) return false;
    return true;
  }
  function anyMove() {
    for (var a = 0; a < tubes.length; a++) for (var b = 0; b < tubes.length; b++)
      if (canMove(a, b) && !(monoFull(tubes[a]))) return true;
    return false;
  }

  /* ---------- Level lifecycle ---------- */
  function buildTubes(raw) {
    return raw.map(function (t) {
      return t.map(function (c, i) { return { c: c, k: !P.hidden || i === t.length - 1 }; });
    });
  }
  function startLevel(n) {
    level = n;
    P = LV.params(n);
    cap = P.cap;
    var raw = (cache && cache.level === n) ? cache.raw : LV.generate(n);
    cache = null;
    tubes = buildTubes(raw);
    hist = []; moves = 0; selected = -1; cursor = 0; anim = null; parts = [];
    extraUsed = false; stuck = false; stuckReported = false; winBtn = null;
    state = 'play';
    primeReward();
    layout();
    dirty = true;
  }

  function gameOverEvt() { try { GS.game.gameOver(); } catch (e) {} }

  function restart() {
    if (state !== 'play' || anim) return;
    if (moves > 0 || stuck) { if (!stuckReported) gameOverEvt(); }
    startLevel(level);
    sfx('drop');
  }

  function completeLevel() {
    state = 'won';
    winAt = performance.now();
    selected = -1;
    wonGain = 100 + level * 10;
    save.solved += 1;
    save.score += wonGain;
    save.level = level + 1;
    if (save.level > save.best) save.best = save.level;
    persist();
    try { GS.score.update(save.score); } catch (e) {}
    try { GS.game.levelComplete(level); } catch (e) {}
    sfx('win');
    for (var i = 0; i < 70; i++) {
      var ang = Math.random() * 6.283, sp = 120 + Math.random() * 380;
      parts.push({ x: W / 2, y: H * 0.38, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 160,
        c: COLORS[i % COLORS.length], r: 3 + Math.random() * 4, life: 1.4 + Math.random() * 0.8 });
    }
    // Build the next level while the player reads the result.
    setTimeout(function () {
      try { cache = { level: save.level, raw: LV.generate(save.level) }; } catch (e) { cache = null; }
    }, 60);
    dirty = true;
  }

  function nextLevel() {
    if (state !== 'won' || adBusy) return;
    adBusy = true;
    var proceeded = false, started = false;
    function go() {
      if (proceeded) return;
      proceeded = true; adBusy = false; adActive = false;
      startLevel(save.level);
    }
    try {
      GS.ad.break({
        type: 'next',
        name: 'next_level',
        beforeAd: function () { started = true; adActive = true; },
        afterAd: function () { adActive = false; },
        adBreakDone: function () { go(); }
      });
    } catch (e) { go(); }
    setTimeout(function () { if (!started && !proceeded) go(); }, 2500);
  }

  /* ---------- Rewarded ad: one free extra tube per level ---------- */
  function primeReward() {
    var token = ++rewardToken;
    rewardAvail = false; rewardShow = null; rewardViewed = false;
    try {
      GS.ad.break({
        type: 'reward',
        name: 'extra_tube',
        beforeReward: function (showFn) {
          if (token !== rewardToken) return;
          rewardShow = showFn; rewardAvail = true; dirty = true;
        },
        beforeAd: function () { adActive = true; },
        afterAd: function () { adActive = false; dirty = true; },
        adDismissed: function () { rewardViewed = false; },
        adViewed: function () { rewardViewed = true; },
        adBreakDone: function () {
          if (token !== rewardToken) return;
          rewardAvail = false; rewardShow = null;
          if (rewardViewed && state === 'play' && !extraUsed) addTube();
          dirty = true;
        }
      });
    } catch (e) {}
  }
  function useReward() {
    if (!rewardAvail || !rewardShow || state !== 'play') return;
    var f = rewardShow; rewardShow = null;
    try { f(); } catch (e) { rewardAvail = false; }
  }
  function addTube() {
    extraUsed = true; stuck = false;
    tubes.push([]);
    layout(); sfx('tube'); dirty = true;
  }

  /* ---------- Moves ---------- */
  function slotPos(ti, i) {
    var r = lay.tubes[ti];
    return { x: r.cx, y: r.y + r.h - lay.d * 0.3 - lay.d * SP * (i + 0.5) };
  }
  function liftPos(ti) {
    var r = lay.tubes[ti];
    return { x: r.cx, y: r.y - lay.d * 0.55 };
  }
  function moveAnimated(a, b) {
    var from = liftPos(a);
    var ball = tubes[a].pop();
    tubes[b].push(ball);
    var s = tubes[a];
    if (s.length) s[s.length - 1].k = true;
    hist.push([a, b]); if (hist.length > 400) hist.shift();
    moves++;
    var to = slotPos(b, tubes[b].length - 1);
    anim = { c: ball.c, k: ball.k, x0: from.x, y0: from.y, x1: to.x, y1: to.y, t: 0, dur: 0.24, tube: b };
    sfx('drop');
    dirty = true;
  }
  function afterMove() {
    anim = null;
    if (solvedNow()) { completeLevel(); return; }
    if (!anyMove()) {
      stuck = true;
      if (!stuckReported) { stuckReported = true; gameOverEvt(); }
    }
    dirty = true;
  }
  function tapTube(i) {
    if (state !== 'play' || anim) return;
    if (selected < 0) {
      if (tubes[i].length && !monoFull(tubes[i])) { selected = i; sfx('pick'); }
    } else if (selected === i) {
      selected = -1; sfx('drop');
    } else if (canMove(selected, i)) {
      var a = selected; selected = -1; moveAnimated(a, i);
    } else if (tubes[i].length && !monoFull(tubes[i])) {
      selected = i; sfx('pick');
    } else {
      selected = -1; sfx('bad');
    }
    dirty = true;
  }
  function undo() {
    if (state !== 'play' || anim || !hist.length) return;
    var m = hist.pop();
    var b = tubes[m[1]].pop();
    tubes[m[0]].push(b);
    moves = Math.max(0, moves - 1);
    selected = -1; stuck = false;
    sfx('pick'); dirty = true;
  }

  /* ---------- Layout ---------- */
  function resize() {
    var w = window.innerWidth || document.documentElement.clientWidth;
    var h = window.innerHeight || document.documentElement.clientHeight;
    var r = Math.min(window.devicePixelRatio || 1, 2);
    if (w === W && h === H && r === dpr) return;
    W = w; H = h; dpr = r;
    makeDeco(); readInsets();
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    if (tubes.length) layout();
    dirty = true;
  }
  function layout() {
    var T = tubes.length;
    var compact = H < 480; // landscape phones / very short windows
    var top = compact ? 38 + inset.t * 0.5 : Math.max(64, Math.min(100, H * 0.12)) + inset.t;
    var bot = (compact ? 54 : Math.max(80, Math.min(112, H * 0.14))) + inset.b;
    var extra = (P && P.hidden) ? (compact ? 16 : 20) : 0;
    var sx = Math.max(10, Math.max(inset.l, inset.r) + 4);
    var ax = sx, ay = top + extra, aw = W - sx * 2, ah = H - top - bot - extra;
    var best = null, per, rows;
    for (per = 1; per <= T; per++) {
      rows = Math.ceil(T / per);
      var dw = aw / (per * 1.3 + (per - 1) * 0.35);
      var dh = ah / (rows * (cap * SP + 0.6) + (rows - 1) * 1.35 + 1.25);
      var dd = Math.min(dw, dh, 64);
      if (!best || dd > best.d + 0.01) best = { d: dd, per: per, rows: rows };
    }
    var d = Math.max(best.d, 8);
    var tw = d * 1.3, gx = d * 0.35, th = d * (cap * SP + 0.6), gy = d * 1.35;
    var totalH = best.rows * th + (best.rows - 1) * gy + d * 1.25;
    var y0 = ay + Math.max(0, (ah - totalH) / 2) + d * 1.25;
    var out = [];
    for (var r = 0; r < best.rows; r++) {
      var count = Math.min(best.per, T - r * best.per);
      var rowW = count * tw + (count - 1) * gx;
      var x0 = (W - rowW) / 2;
      for (var c = 0; c < count; c++) {
        var x = x0 + c * (tw + gx);
        out.push({ x: x, y: y0 + r * (th + gy), w: tw, h: th, cx: x + tw / 2 });
      }
    }
    lay = { tubes: out, d: d, top: top, bot: bot, compact: compact, extra: extra };
  }

  /* ---------- Drawing ---------- */
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function text(s, x, y, size, color, align, weight) {
    ctx.font = (weight || 700) + ' ' + size + 'px ' + FONT;
    ctx.fillStyle = color; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s, x, y);
  }
  function fitText(s, x, y, size, color, align, weight, maxW) {
    ctx.font = (weight || 700) + ' ' + size + 'px ' + FONT;
    var w = ctx.measureText(s).width;
    if (w > maxW) size = Math.max(8, size * maxW / w);
    text(s, x, y, size, color, align, weight);
  }
  function makeDeco() {
    deco = [];
    var seed = 12345;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < 26; i++) deco.push({ t: i % 4 === 0 ? 'h' : (i % 3 === 0 ? 'b' : 's'), x: rnd(), y: rnd(), z: 0.5 + rnd() });
  }
  function heart(x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.9);
    ctx.bezierCurveTo(x + s * 1.6, y - s * 0.2, x + s * 0.7, y - s * 1.2, x, y - s * 0.4);
    ctx.bezierCurveTo(x - s * 0.7, y - s * 1.2, x - s * 1.6, y - s * 0.2, x, y + s * 0.9);
    ctx.closePath();
  }
  function sparkle(x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y);
    ctx.quadraticCurveTo(x, y, x, y + s); ctx.quadraticCurveTo(x, y, x - s, y);
    ctx.quadraticCurveTo(x, y, x, y - s); ctx.closePath();
  }
  function background() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, BG_TOP); g.addColorStop(0.55, BG_MID); g.addColorStop(1, BG_BOT);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var m = Math.min(W, H) / 400;
    for (var i = 0; i < deco.length; i++) {
      var d = deco[i], x = d.x * W, y = d.y * H;
      if (d.t === 'b') { ctx.beginPath(); ctx.arc(x, y, (14 + d.z * 22) * m, 0, 6.283); ctx.fillStyle = 'rgba(255,214,240,0.07)'; ctx.fill(); }
      else if (d.t === 'h') { ctx.fillStyle = 'rgba(255,170,210,0.30)'; heart(x, y, 7 * d.z * m); ctx.fill(); }
      else { ctx.fillStyle = 'rgba(255,240,200,0.55)'; sparkle(x, y, 7 * d.z * m); ctx.fill(); }
    }
  }
  // Cute forehead stickers: one per colour, white with a soft plum outline
  function cute(c, x, y, s) {
    var lw = Math.max(1, s * 0.26), LINE = 'rgba(74,35,88,0.9)', i;
    ctx.save(); ctx.translate(x, y);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    function fs() { ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = LINE; ctx.lineWidth = lw; ctx.stroke(); }
    function blob(list) { // union of circles with one outline
      var k;
      ctx.strokeStyle = LINE; ctx.lineWidth = lw * 2;
      for (k = 0; k < list.length; k++) { ctx.beginPath(); ctx.arc(list[k][0] * s, list[k][1] * s, list[k][2] * s, 0, 6.283); ctx.stroke(); }
      ctx.fillStyle = '#fff';
      for (k = 0; k < list.length; k++) { ctx.beginPath(); ctx.arc(list[k][0] * s, list[k][1] * s, list[k][2] * s, 0, 6.283); ctx.fill(); }
    }
    switch (c) {
      case 0: heart(0, 0, s * 1.05); fs(); break;                       // heart
      case 1:                                                            // star
        ctx.beginPath();
        for (i = 0; i < 10; i++) { var rd = i % 2 ? s * 0.5 : s * 1.15, an = -1.5708 + i * 0.6283; ctx.lineTo(Math.cos(an) * rd, Math.sin(an) * rd); }
        ctx.closePath(); fs(); break;
      case 2:                                                            // flower
        blob([[0, -0.62, 0.45], [0.59, -0.19, 0.45], [0.36, 0.5, 0.45], [-0.36, 0.5, 0.45], [-0.59, -0.19, 0.45]]);
        ctx.beginPath(); ctx.arc(0, 0, s * 0.3, 0, 6.283); ctx.fillStyle = '#ffd25a'; ctx.fill(); ctx.strokeStyle = LINE; ctx.lineWidth = lw * 0.7; ctx.stroke();
        break;
      case 3:                                                            // moon
        ctx.beginPath(); ctx.moveTo(s * 0.3, -s); ctx.bezierCurveTo(-s * 1.3, -s * 0.9, -s * 1.3, s * 0.9, s * 0.3, s);
        ctx.bezierCurveTo(-s * 0.45, s * 0.5, -s * 0.45, -s * 0.5, s * 0.3, -s); ctx.closePath(); fs(); break;
      case 4:                                                            // carrot
        ctx.beginPath(); ctx.ellipse(-s * 0.28, -s * 0.8, s * 0.22, s * 0.4, -0.45, 0, 6.283); fs();
        ctx.beginPath(); ctx.ellipse(s * 0.28, -s * 0.8, s * 0.22, s * 0.4, 0.45, 0, 6.283); fs();
        ctx.beginPath(); ctx.moveTo(-s * 0.6, -s * 0.45); ctx.lineTo(s * 0.6, -s * 0.45); ctx.lineTo(0, s * 1.1); ctx.closePath(); fs(); break;
      case 5: blob([[-0.6, 0.25, 0.45], [0, -0.1, 0.62], [0.6, 0.25, 0.45], [0, 0.35, 0.45]]); break;   // cloud
      case 6:                                                            // bow
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-s * 1.15, -s * 0.7); ctx.lineTo(-s * 1.15, s * 0.7); ctx.closePath(); fs();
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(s * 1.15, -s * 0.7); ctx.lineTo(s * 1.15, s * 0.7); ctx.closePath(); fs();
        ctx.beginPath(); ctx.arc(0, 0, s * 0.32, 0, 6.283); fs(); break;
      case 7: blob([[-0.48, 0, 0.5], [0.48, 0, 0.5], [0, -0.48, 0.5], [0, 0.48, 0.5]]); break;           // clover
      case 8:                                                            // droplet
        ctx.beginPath(); ctx.moveTo(0, -s * 1.15); ctx.bezierCurveTo(s * 0.3, -s * 0.5, s * 0.9, 0, s * 0.9, s * 0.35);
        ctx.arc(0, s * 0.35, s * 0.9, 0, Math.PI, false); ctx.bezierCurveTo(-s * 0.9, 0, -s * 0.3, -s * 0.5, 0, -s * 1.15); ctx.closePath(); fs(); break;
      case 9:                                                            // gem
        ctx.beginPath(); ctx.moveTo(-s * 0.6, -s * 0.8); ctx.lineTo(s * 0.6, -s * 0.8); ctx.lineTo(s * 1.0, -s * 0.15);
        ctx.lineTo(0, s * 1.0); ctx.lineTo(-s * 1.0, -s * 0.15); ctx.closePath(); fs();
        ctx.beginPath(); ctx.moveTo(-s * 1.0, -s * 0.15); ctx.lineTo(s * 1.0, -s * 0.15); ctx.lineWidth = lw * 0.6; ctx.stroke(); break;
      case 10: blob([[0, 0.38, 0.55], [-0.72, -0.12, 0.27], [-0.25, -0.62, 0.28], [0.25, -0.62, 0.28], [0.72, -0.12, 0.27]]); break; // paw
      default: sparkle(0, 0, s * 1.3); fs();                             // sparkle
    }
    ctx.restore();
  }
  function ear(x, y, rx, ry, rot, fill, line) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 6.283);
    ctx.fillStyle = fill; ctx.fill();
    if (line) { ctx.strokeStyle = line; ctx.lineWidth = Math.max(1, rx * 0.22); ctx.stroke(); }
    ctx.restore();
  }
  // A bunny face. c = colour index, known = false draws a mystery bunny, happy = closed smiling eyes.
  function ball(x, y, r, c, known, happy) {
    var base = known ? COLORS[c] : '#8d7bbd', line = 'rgba(86,40,100,0.28)', sd;
    for (sd = -1; sd <= 1; sd += 2) {
      ear(x + sd * r * 0.45, y - r * 1.06, r * 0.31, r * 0.66, sd * 0.17, base, line);
      ear(x + sd * r * 0.45, y - r * 1.02, r * 0.15, r * 0.45, sd * 0.17, 'rgba(255,190,214,0.95)');
    }
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283);
    ctx.fillStyle = base; ctx.fill();
    var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.05, x, y, r * 1.05);
    g.addColorStop(0, 'rgba(255,255,255,0.42)'); g.addColorStop(0.55, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(90,30,110,0.16)');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = line; ctx.lineWidth = Math.max(1, r * 0.07); ctx.stroke();
    // cheeks
    ctx.fillStyle = 'rgba(255,105,150,0.42)';
    for (sd = -1; sd <= 1; sd += 2) { ctx.beginPath(); ctx.ellipse(x + sd * r * 0.6, y + r * 0.42, r * 0.17, r * 0.11, 0, 0, 6.283); ctx.fill(); }
    if (!known) {
      text('?', x, y - r * 0.05, r * 1.15, 'rgba(255,255,255,0.9)', 'center', 800);
      return;
    }
    // eyes
    for (sd = -1; sd <= 1; sd += 2) {
      var ex = x + sd * r * 0.36, ey = y + r * 0.14;
      if (happy) {
        ctx.beginPath(); ctx.arc(ex, ey + r * 0.07, r * 0.14, Math.PI * 1.08, Math.PI * 1.92);
        ctx.strokeStyle = PLUM; ctx.lineWidth = Math.max(1.5, r * 0.1); ctx.lineCap = 'round'; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.115, r * 0.16, 0, 0, 6.283);
        ctx.fillStyle = PLUM; ctx.fill();
        ctx.beginPath(); ctx.arc(ex - r * 0.035, ey - r * 0.06, r * 0.05, 0, 6.283);
        ctx.fillStyle = '#fff'; ctx.fill();
      }
    }
    // nose + mouth
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.36, r * 0.09, r * 0.065, 0, 0, 6.283);
    ctx.fillStyle = '#ff6f98'; ctx.fill();
    ctx.beginPath();
    ctx.arc(x - r * 0.09, y + r * 0.44, r * 0.09, 0.15, Math.PI - 0.15);
    ctx.arc(x + r * 0.09, y + r * 0.44, r * 0.09, 0.15, Math.PI - 0.15);
    ctx.strokeStyle = PLUM; ctx.lineWidth = Math.max(1.2, r * 0.065); ctx.lineCap = 'round'; ctx.stroke();
    // cute sticker on the forehead tells the colours apart
    cute(c, x, y - r * 0.54, r * 0.34);
  }
  function button(id, label, sub, x, y, w, h, primary) {
    ctx.save();
    rr(x, y, w, h, Math.min(22, h / 2));
    ctx.fillStyle = primary ? ACCENT : 'rgba(255,255,255,0.16)'; ctx.fill();
    if (!primary) { ctx.strokeStyle = 'rgba(255,222,246,0.55)'; ctx.lineWidth = 1.5; ctx.stroke(); }
    var tc = primary ? INK : TEXT;
    if (sub) { text(label, x + w / 2, y + h * 0.38, Math.min(18, h * 0.34), tc); text(sub, x + w / 2, y + h * 0.72, Math.min(12, h * 0.23), primary ? 'rgba(58,31,92,0.8)' : MUTED, 'center', 600); }
    else text(label, x + w / 2, y + h / 2, Math.min(18, h * 0.36), tc);
    ctx.restore();
    btns.push({ id: id, x: x, y: y, w: w, h: h });
  }

  function drawTube(i) {
    var r = lay.tubes[i], t = tubes[i], d = lay.d;
    var done = t.length && monoFull(t) && (P && (!P.hidden || state === 'won' || t.every(function (b) { return b.k; })));
    rr(r.x, r.y, r.w, r.h, r.w * 0.42);
    ctx.fillStyle = 'rgba(255,235,250,0.13)'; ctx.fill();
    ctx.lineWidth = (i === selected) ? 3.5 : 2;
    ctx.strokeStyle = (i === selected) ? ACCENT : done ? COLORS[t[0].c] : 'rgba(255,225,247,0.6)';
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r.x + r.w * 0.16, r.y + r.h * 0.18); ctx.lineTo(r.x + r.w * 0.16, r.y + r.h * 0.6);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke();
    if (kbd && i === cursor && state === 'play') {
      rr(r.x - 5, r.y - 5, r.w + 10, r.h + 10, r.w * 0.5);
      ctx.strokeStyle = TEXT; ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
    }
    var rad = d * 0.46;
    for (var k = 0; k < t.length; k++) {
      var isTop = k === t.length - 1;
      if (anim && anim.tube === i && isTop) continue; // drawn by the animation
      var p;
      if (i === selected && isTop) p = liftPos(i); else p = slotPos(i, k);
      ball(p.x, p.y, rad, t[k].c, t[k].k || state === 'won', !!done || state === 'won');
    }
  }

  function render() {
    if (!lay) { background(); return; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    background();
    btns = []; winBtn = null;
    var topH = lay.top, cmp = lay.compact;
    var hy = cmp ? topH * 0.5 + inset.t * 0.25 : topH * 0.42 + inset.t * 0.5;
    var hx = Math.max(16, Math.max(inset.l, inset.r) + 6), hs = Math.min(15, Math.max(12, topH * 0.3));
    var sideW = Math.max(60, (W - 2 * hx) / 2 - 80);
    text('Level ' + level, W / 2, hy, cmp ? 18 : Math.min(30, (topH - inset.t) * 0.4), TEXT, 'center', 800);
    fitText('Moves ' + moves, hx, hy, hs, MUTED, 'left', 600, sideW);
    fitText('Score ' + save.score, W - hx, hy, hs, MUTED, 'right', 600, sideW);
    if (P && P.hidden) {
      var my = cmp ? topH + lay.extra * 0.45 : topH - 14 + inset.t * 0;
      fitText('Mystery level: only the top ball shows its colour', W / 2, my, 13, ACCENT, 'center', 600, W - 24);
    }

    for (var i = 0; i < tubes.length; i++) drawTube(i);
    if (anim) {
      var e = Math.min(1, anim.t / anim.dur), s = e * e * (3 - 2 * e);
      var ax = anim.x0 + (anim.x1 - anim.x0) * s;
      var ay = anim.y0 + (anim.y1 - anim.y0) * s - Math.sin(Math.PI * s) * lay.d * 0.9;
      ball(ax, ay, lay.d * 0.46, anim.c, anim.k);
    }

    // Bottom controls: only controls that can be used right now are drawn.
    var by = H - lay.bot, bh = Math.min(60, lay.bot - inset.b - (lay.compact ? 12 : 20));
    var list = [];
    if (state === 'play') {
      if (hist.length && !anim) list.push({ id: 'undo', label: 'Undo' });
      list.push({ id: 'restart', label: 'Restart' });
      if (rewardAvail && !extraUsed) list.push({ id: 'reward', label: 'Extra tube', sub: 'Watch an ad', primary: true });
    }
    var n = list.length, gap = 10, bw = Math.min(150, (W - 20 - gap * (n - 1)) / Math.max(n, 1));
    var tot = n * bw + (n - 1) * gap, bx = (W - tot) / 2;
    for (var j = 0; j < n; j++) {
      var b = list[j];
      button(b.id, b.label, b.sub, bx + j * (bw + gap), by + (lay.bot - inset.b - bh) / 2, bw, bh, b.primary);
    }
    if (stuck && state === 'play') {
      fitText('No moves left. Undo, restart or add a tube.', W / 2, by - (lay.compact ? 8 : 14), 15, ACCENT, 'center', 700, W - 24);
    }

    // Confetti
    for (var q = 0; q < parts.length; q++) {
      var pt = parts[q];
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life));
      ctx.fillStyle = pt.c; heart(pt.x, pt.y, pt.r * 0.9); ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (state === 'won') {
      var age = Math.min(1, (performance.now() - winAt) / 350);
      ctx.fillStyle = 'rgba(28,14,48,' + (0.6 * age) + ')'; ctx.fillRect(0, 0, W, H);
      var pw = Math.min(320, W - 40), ph = 232, px = (W - pw) / 2, py = H * 0.5 - ph / 2 + 14 + (1 - age) * 24;
      var sc = Math.min(1, (H - 16) / 272); // shrink panel on short screens
      ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(sc, sc); ctx.translate(-W / 2, -H / 2);
      ctx.globalAlpha = age;
      var bc = [0, 4, 8];
      for (var bi = 0; bi < 3; bi++) ball(W / 2 + (bi - 1) * 62, py + 8, 21, bc[bi], true, true);
      rr(px, py, pw, ph, 26); ctx.fillStyle = '#4a2c78'; ctx.fill();
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 2; ctx.stroke();
      text('Level ' + level + ' solved!', W / 2, py + 52, 28, TEXT, 'center', 800);
      text(moves + ' moves', W / 2, py + 92, 17, MUTED, 'center', 600);
      text('+' + wonGain + ' points', W / 2, py + 122, 17, ACCENT, 'center', 700);
      var nb = { id: 'next', x: px + 24, y: py + ph - 76, w: pw - 48, h: 54 };
      rr(nb.x, nb.y, nb.w, nb.h, 27); ctx.fillStyle = ACCENT; ctx.fill();
      text('Next level', W / 2, nb.y + nb.h / 2, 20, INK, 'center', 800);
      ctx.globalAlpha = 1;
      ctx.restore();
      winBtn = { id: 'next', x: W / 2 + (nb.x - W / 2) * sc, y: H / 2 + (nb.y - H / 2) * sc, w: nb.w * sc, h: nb.h * sc };
    }

    if (paused) {
      ctx.fillStyle = 'rgba(28,14,48,0.8)'; ctx.fillRect(0, 0, W, H);
      text('Paused', W / 2, H / 2, 34, TEXT, 'center', 800);
    }
  }

  function splash() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    background();
    ball(W / 2, H * 0.36, Math.min(46, W * 0.12), 0, true, false);
    text('Fi', W / 2, H * 0.5, Math.min(46, W * 0.12), TEXT, 'center', 800);
    text('Infinite', W / 2, H * 0.5 + Math.min(40, W * 0.1), Math.min(26, W * 0.07), ACCENT, 'center', 700);
  }

  /* ---------- Loop ---------- */
  function frame(t) {
    requestAnimationFrame(frame);
    if (paused) return;
    var dt = Math.min(0.05, (t - (lastT || t)) / 1000); lastT = t;
    var w = window.innerWidth, h = window.innerHeight;
    if (w !== W || h !== H) resize();
    if (anim) { anim.t += dt; dirty = true; if (anim.t >= anim.dur) afterMove(); }
    if (parts.length) {
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.vy += 700 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
        if (p.life <= 0 || p.y > H + 20) parts.splice(i, 1);
      }
      dirty = true;
    }
    if (state === 'won' && performance.now() - winAt < 400) dirty = true;
    if (dirty && state !== 'loading') { dirty = false; render(); }
  }

  /* ---------- Input ---------- */
  function hit(b, x, y) { return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }
  function press(x, y) {
    audioInit();
    if (paused || state === 'loading') return;
    if (state === 'won') { if (winBtn && hit(winBtn, x, y)) nextLevel(); return; }
    var i;
    for (i = 0; i < btns.length; i++) if (hit(btns[i], x, y)) {
      var id = btns[i].id;
      if (id === 'undo') undo(); else if (id === 'restart') restart(); else if (id === 'reward') useReward();
      return;
    }
    if (!lay) return;
    var pad = lay.d * 0.35, bestI = -1, bestD = 1e9;
    for (i = 0; i < lay.tubes.length; i++) {
      var r = lay.tubes[i];
      if (x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - lay.d * 1.1 && y <= r.y + r.h + pad) {
        var dist = Math.abs(x - r.cx);
        if (dist < bestD) { bestD = dist; bestI = i; }
      }
    }
    if (bestI >= 0) { kbd = false; tapTube(bestI); }
  }
  cv.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    var b = cv.getBoundingClientRect();
    press((e.clientX - b.left) * (W / b.width), (e.clientY - b.top) * (H / b.height));
  });
  window.addEventListener('keydown', function (e) {
    audioInit();
    if (paused || state === 'loading') return;
    var k = e.key;
    if (state === 'won') { if (k === 'Enter' || k === ' ') { e.preventDefault(); nextLevel(); } return; }
    if (k === 'ArrowRight' || k === 'ArrowDown') { kbd = true; cursor = (cursor + 1) % tubes.length; dirty = true; e.preventDefault(); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { kbd = true; cursor = (cursor + tubes.length - 1) % tubes.length; dirty = true; e.preventDefault(); }
    else if (k === 'Enter' || k === ' ') { kbd = true; tapTube(cursor); e.preventDefault(); }
    else if (k === 'u' || k === 'U' || k === 'z' || k === 'Z') undo();
    else if (k === 'r' || k === 'R') restart();
    else if (/^[1-9]$/.test(k) && +k <= tubes.length) { kbd = true; cursor = +k - 1; tapTube(cursor); }
  });
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ---------- Pause / resume (GameSnacks callbacks only) ---------- */
  try {
    GS.game.onPause(function () { paused = true; persist(); if (lay) render(); });
    GS.game.onResume(function () { paused = false; lastT = 0; dirty = true; });
  } catch (e) {}

  /* ---------- Boot ---------- */
  resize();
  splash();
  try { GS.game.firstFrameReady(); } catch (e) {}

  var booted = false;
  function boot(raw, trusted) {
    if (booted) return;
    booted = true;
    if (raw) {
      try {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          if (o.level >= 1) save.level = Math.floor(o.level);
          if (o.best >= 1) save.best = Math.floor(o.best);
          if (o.score >= 0) save.score = Math.floor(o.score);
          if (o.solved >= 0) save.solved = Math.floor(o.solved);
        }
      } catch (e) {}
    }
    canSave = trusted;
    startLevel(save.level);
    render();
    try { GS.game.ready(); } catch (e) {}
  }
  sget('save').then(function (v) { boot(v, true); });
  setTimeout(function () { boot(null, false); }, 3000); // storage never answered: play without saving
  requestAnimationFrame(frame);

  // Test hook (harmless in production)
  window.__sortopia = { tapTube: tapTube, state: function () { return { level: level, tubes: tubes, state: state, moves: moves }; } };
})();
