/* Sortopia Infinite - level generation and solver (no DOM, no network) */
(function (root) {
  'use strict';

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Difficulty curve. Levels never run out: after the curve tops out,
  // variety comes from taller tubes and mystery levels.
  function params(level) {
    var colors = Math.min(3 + Math.floor((level - 1) / 2), 12);
    var cap = 4;
    if (level >= 12 && level % 4 === 0) { cap = 5; colors = Math.min(colors, 9); }
    var hidden = level >= 10 && level % 5 === 0;
    return { colors: colors, cap: cap, empty: 2, hidden: hidden };
  }

  function isMonoFull(t, cap) {
    if (t.length !== cap) return false;
    for (var i = 1; i < t.length; i++) if (t[i] !== t[0]) return false;
    return true;
  }
  function isSolved(tubes, cap) {
    for (var i = 0; i < tubes.length; i++) {
      var t = tubes[i];
      if (t.length !== 0 && !isMonoFull(t, cap)) return false;
    }
    return true;
  }
  function isMono(t) {
    for (var i = 1; i < t.length; i++) if (t[i] !== t[0]) return false;
    return true;
  }
  function key(tubes) {
    var k = [];
    for (var i = 0; i < tubes.length; i++) k.push(tubes[i].join(','));
    k.sort();
    return k.join('|');
  }

  function moves(tubes, cap) {
    var out = [];
    for (var a = 0; a < tubes.length; a++) {
      var s = tubes[a];
      if (!s.length || isMonoFull(s, cap)) continue;
      var top = s[s.length - 1];
      var sMono = isMono(s);
      for (var b = 0; b < tubes.length; b++) {
        if (a === b) continue;
        var d = tubes[b];
        if (d.length >= cap) continue;
        if (d.length === 0) {
          if (sMono) continue; // pointless: mono tube into empty tube
          out.push([a, b, 1]);
        } else if (d[d.length - 1] === top) {
          var score = 3;
          if (sMono) score += 2;
          if (d.length + 1 === cap && isMono(d)) score += 4;
          out.push([a, b, score]);
        }
      }
    }
    out.sort(function (x, y) { return y[2] - x[2]; });
    return out;
  }

  function solve(start, cap, limit) {
    var seen = {}, nodes = 0, path = [];
    function dfs(state) {
      if (isSolved(state, cap)) return true;
      if (++nodes > limit) return false;
      var k = key(state);
      if (seen[k]) return false;
      seen[k] = 1;
      var ms = moves(state, cap);
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i];
        var next = state.map(function (t) { return t.slice(); });
        next[m[1]].push(next[m[0]].pop());
        path.push([m[0], m[1]]);
        if (dfs(next)) return true;
        path.pop();
        if (nodes > limit) return false;
      }
      return false;
    }
    var copy = start.map(function (t) { return t.slice(); });
    return dfs(copy) ? path : null;
  }

  // Guaranteed-solvable fallback: scramble a solved board with reverse moves.
  function scramble(p, rnd) {
    var tubes = [], i, c;
    for (c = 0; c < p.colors; c++) { var t = []; for (i = 0; i < p.cap; i++) t.push(c); tubes.push(t); }
    for (i = 0; i < p.empty; i++) tubes.push([]);
    var steps = p.colors * p.cap * 12;
    for (var s = 0; s < steps; s++) {
      var srcs = [];
      for (i = 0; i < tubes.length; i++) {
        var u = tubes[i];
        if (u.length === 1 || (u.length > 1 && u[u.length - 1] === u[u.length - 2])) srcs.push(i);
      }
      if (!srcs.length) break;
      var a = srcs[Math.floor(rnd() * srcs.length)];
      var dsts = [];
      for (i = 0; i < tubes.length; i++) if (i !== a && tubes[i].length < p.cap) dsts.push(i);
      if (!dsts.length) continue;
      var b = dsts[Math.floor(rnd() * dsts.length)];
      tubes[b].push(tubes[a].pop());
    }
    return tubes;
  }

  function generate(level) {
    var p = params(level);
    var rnd = mulberry32((level * 7919 + 12345) >>> 0);
    for (var attempt = 0; attempt < 30; attempt++) {
      var balls = [], c, k, i;
      for (c = 0; c < p.colors; c++) for (k = 0; k < p.cap; k++) balls.push(c);
      for (i = balls.length - 1; i > 0; i--) {
        var j = Math.floor(rnd() * (i + 1));
        var tmp = balls[i]; balls[i] = balls[j]; balls[j] = tmp;
      }
      var tubes = [];
      for (i = 0; i < p.colors; i++) tubes.push(balls.slice(i * p.cap, (i + 1) * p.cap));
      for (i = 0; i < p.empty; i++) tubes.push([]);
      var bad = false;
      for (i = 0; i < tubes.length; i++) if (isMonoFull(tubes[i], p.cap)) bad = true;
      if (bad) continue;
      if (solve(tubes, p.cap, 25000)) return tubes;
    }
    var fb = scramble(p, rnd);
    return fb;
  }

  var API = { params: params, generate: generate, solve: solve, isSolved: isSolved, scramble: scramble, mulberry32: mulberry32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.Levels = API;
})(typeof window !== 'undefined' ? window : this);
