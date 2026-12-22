/* ═══════════════════════════════════════════════════════════════
   JUNGYUWORLD v2 — Interactive Showcase engine
   · WebGL gothic crystal (Three.js r158, local vendor) + 2D fallback
   · Procedural Web Audio (music box / glass chimes / bamboo thock)
   · Pointer FX, magnetic buttons, 3D tilt cards, custom cursor
   · Lucky capsule gacha · CRT TV · Shishi-odoshi 3.0
   ═══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var smooth = function (a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);
  var isSmall = function () { return window.innerWidth < 760; };

  var scrollP = 0;
  var pointer = { tx: 0, ty: 0, x: 0, y: 0 };
  var webglApi = null;

  function safe(name, fn) {
    try { fn(); } catch (e) {
      if (window.console && console.warn) console.warn('[showcase] ' + name + ' skipped:', e && e.message);
    }
  }

  /* ══════════════════════════════════════════════════════════════
     SOUND ENGINE — 100% procedural Web Audio (no audio files)
     ══════════════════════════════════════════════════════════════ */
  var Sound = (function () {
    var ctx = null, master = null, musicGain = null, sfxGain = null;
    var on = false, timer = null, step = 0, nextTime = 0;
    var SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25];
    var PATTERN = [0, 4, 2, 7, 4, 2, 8, 4, 0, 5, 4, 7, 2, 4, 6, -1];

    function ensure() {
      if (ctx) return true;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);

        // generated reverb impulse (2.4s, glassy tail)
        var len = Math.floor(ctx.sampleRate * 2.4);
        var buf = ctx.createBuffer(2, len, ctx.sampleRate);
        for (var ch = 0; ch < 2; ch++) {
          var d = buf.getChannelData(ch);
          for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
        }
        var conv = ctx.createConvolver(); conv.buffer = buf;
        var wet = ctx.createGain(); wet.gain.value = 0.42;
        conv.connect(wet); wet.connect(master);

        musicGain = ctx.createGain(); musicGain.gain.value = 0.5;
        musicGain.connect(master); musicGain.connect(conv);

        // low drone pad
        var pad1 = ctx.createOscillator(); pad1.type = 'sine'; pad1.frequency.value = 55;
        var pad2 = ctx.createOscillator(); pad2.type = 'sine'; pad2.frequency.value = 82.41;
        var padG = ctx.createGain(); padG.gain.value = 0.05;
        pad1.connect(padG); pad2.connect(padG); padG.connect(musicGain);
        pad1.start(); pad2.start();

        sfxGain = ctx.createGain(); sfxGain.gain.value = 0.55; sfxGain.connect(ctx.destination);
        return true;
      } catch (e) { ctx = null; return false; }
    }

    function note(freq, t, dur, vol, type) {
      if (!ctx) return;
      try {
        var o = ctx.createOscillator(); var g = ctx.createGain();
        o.type = type || 'sine';
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(musicGain);
        o.start(t); o.stop(t + dur + 0.05);
      } catch (e) {}
    }

    function playStep(i, t) {
      var idx = PATTERN[i % PATTERN.length];
      if (idx < 0) return;
      var f = SCALE[idx];
      note(f, t, 1.7, 0.12, 'sine');
      note(f * 2, t, 0.9, 0.035, 'triangle');
      if (i % 8 === 0) note(f * 4, t + 0.23, 2.4, 0.028, 'sine');
      if (i % 16 === 12) note(SCALE[(idx + 3) % SCALE.length] * 2, t + 0.12, 2.6, 0.03, 'sine');
    }

    function scheduler() {
      if (!on || !ctx) return;
      try {
        while (nextTime < ctx.currentTime + 0.3) {
          playStep(step, nextTime);
          step++;
          nextTime += 0.46;
        }
      } catch (e) {}
    }

    function toggle() {
      if (!ensure()) return false;
      try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) {}
      on = !on;
      var now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(on ? 0.55 : 0, now + 0.5);
      if (on) {
        step = 0; nextTime = now + 0.12;
        scheduler();
        if (timer) clearInterval(timer);
        timer = setInterval(scheduler, 90);
      } else if (timer) { clearInterval(timer); timer = null; }
      return on;
    }

    function sfxReady() {
      if (!ensure()) return false;
      try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) {}
      return true;
    }

    function click() {
      if (!sfxReady()) return;
      try {
        var now = ctx.currentTime;
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(820, now);
        o.frequency.exponentialRampToValueAtTime(360, now + 0.06);
        g.gain.setValueAtTime(0.12, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
        o.connect(g); g.connect(sfxGain); o.start(now); o.stop(now + 0.09);
      } catch (e) {}
    }

    function thock() {
      if (!sfxReady()) return;
      try {
        var now = ctx.currentTime;
        var o1 = ctx.createOscillator(), g1 = ctx.createGain();
        o1.type = 'sine';
        o1.frequency.setValueAtTime(195, now);
        o1.frequency.exponentialRampToValueAtTime(38, now + 0.25);
        g1.gain.setValueAtTime(0.55, now);
        g1.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        o1.connect(g1); g1.connect(sfxGain); o1.start(now); o1.stop(now + 0.3);

        var o2 = ctx.createOscillator(), g2 = ctx.createGain();
        o2.type = 'triangle';
        o2.frequency.setValueAtTime(640, now);
        o2.frequency.exponentialRampToValueAtTime(120, now + 0.09);
        g2.gain.setValueAtTime(0.32, now);
        g2.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        o2.connect(g2); g2.connect(sfxGain); o2.start(now); o2.stop(now + 0.12);
      } catch (e) {}
    }

    function sparkle() {
      if (!sfxReady()) return;
      try {
        var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        var now = ctx.currentTime;
        for (var i = 0; i < notes.length; i++) {
          (function (f, t, k) {
            var o = ctx.createOscillator(), g = ctx.createGain();
            o.type = k % 2 ? 'triangle' : 'sine';
            o.frequency.setValueAtTime(f, t);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.14 - k * 0.015, t + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
            o.connect(g); g.connect(sfxGain); o.start(t); o.stop(t + 0.75);
          })(notes[i], now + i * 0.07, i);
        }
      } catch (e) {}
    }

    window.addEventListener('pointerdown', function () {
      if (ctx && ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
    }, { passive: true });

    return { ensure: ensure, toggle: toggle, click: click, thock: thock, sparkle: sparkle, isOn: function () { return on; } };
  })();

  /* ══════════════════════════════════════════════════════════════
     FX CANVAS — pointer trail, sparkles, confetti, rings
     ══════════════════════════════════════════════════════════════ */
  var FX = (function () {
    var cv = $('#fxCanvas');
    if (!cv) return { spark: function () {}, trail: function () {}, burst: function () {}, ring: function () {} };
    var ctx = cv.getContext('2d');
    var w = 0, h = 0, dpr = 1;
    var parts = [];
    var MAX = 420;
    var COLORS = ['#fbe5a3', '#ff2a8d', '#b537ff', '#00f2fe', '#ffffff', '#d4af37'];

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    function add(p) { if (parts.length >= MAX) parts.shift(); parts.push(p); }

    function spark(x, y, o) {
      if (reduced) return;
      o = o || {};
      add({
        type: 'spark', x: x, y: y,
        vx: o.vx != null ? o.vx : (Math.random() - .5) * .8,
        vy: o.vy != null ? o.vy : (Math.random() - .5) * .8 - .1,
        size: o.size || (1 + Math.random() * 1.8),
        life: o.life || (22 + Math.random() * 20),
        maxLife: o.life || (22 + Math.random() * 20),
        color: o.color || (Math.random() < .3 ? '#00f2fe' : '#fbe5a3')
      });
    }

    function trail(x, y) {
      if (reduced) return;
      spark(x, y, { vy: (Math.random() - .5) * .5 - .25, size: .8 + Math.random() * 1.6, life: 20 + Math.random() * 18, color: Math.random() < .25 ? '#ff8ac0' : '#fbe5a3' });
    }

    function burst(x, y, n, power) {
      if (reduced) return;
      n = n || 30; power = power || 8;
      for (var i = 0; i < n; i++) {
        var a = Math.random() * Math.PI * 2;
        var sp = (0.25 + Math.random() * 0.95) * power;
        var life = 60 + Math.random() * 45;
        if (Math.random() < 0.72) {
          add({
            type: 'confetti', x: x, y: y,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2.2,
            g: 0.17, drag: 0.985,
            w: 4 + Math.random() * 6, h: 7 + Math.random() * 8,
            rot: Math.random() * Math.PI * 2, vrot: (Math.random() - .5) * .4,
            color: COLORS[(Math.random() * COLORS.length) | 0],
            life: life, maxLife: life
          });
        } else {
          add({
            type: 'spark', x: x, y: y,
            vx: Math.cos(a) * sp * .8, vy: Math.sin(a) * sp * .8 - .6,
            size: 1.4 + Math.random() * 2.2, life: 30 + Math.random() * 30, maxLife: 60,
            color: COLORS[(Math.random() * COLORS.length) | 0]
          });
        }
      }
    }

    function ring(x, y, color) {
      if (reduced) return;
      add({ type: 'ring', x: x, y: y, r: 6, maxR: 90, life: 30, maxLife: 30, color: color || '#ff2a8d' });
    }

    var fxLast = performance.now();
    function step(now) {
      requestAnimationFrame(step);
      var dt = Math.min(0.05, ((now || performance.now()) - fxLast) / 1000 || 0.016);
      fxLast = now || performance.now();
      var f = dt * 60; /* frame-rate independent lifetime (1 = 60fps frame) */
      if (!parts.length) { ctx.clearRect(0, 0, w, h); return; }
      ctx.clearRect(0, 0, w, h);
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.life -= f;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        if (p.type === 'ring') {
          p.r = lerp(p.r, p.maxR, 1 - Math.pow(1 - 0.14, f));
          var a = p.life / p.maxLife;
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = a * 0.7;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke();
          ctx.globalAlpha = 1;
        } else if (p.type === 'confetti') {
          p.vx *= p.drag; p.vy = p.vy * p.drag + p.g;
          p.x += p.vx * f; p.y += p.vy * f; p.rot += p.vrot * f;
          var lf = p.life / p.maxLife;
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, lf * 1.6);
          ctx.save();
          ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          var squeeze = Math.abs(Math.cos(p.rot * 1.3));
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, Math.max(1, p.h * (0.35 + 0.65 * squeeze)));
          ctx.restore();
          ctx.globalAlpha = 1;
        } else {
          p.x += p.vx * f; p.y += p.vy * f;
          p.vx *= Math.pow(0.975, f); p.vy = p.vy * Math.pow(0.975, f) + 0.008 * f;
          var la = p.life / p.maxLife;
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = la;
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.5 + la * 0.6), 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    requestAnimationFrame(step);

    return { spark: spark, trail: trail, burst: burst, ring: ring };
  })();

  /* ══════════════════════════════════════════════════════════════
     PRELOADER
     ══════════════════════════════════════════════════════════════ */
  safe('preloader', function () {
    var pre = $('#preloader'), bar = $('#preBar'), pct = $('#prePct');
    if (!pre) return;
    var start = performance.now();
    var DUR = reduced ? 80 : 1050;
    var finished = false;
    function finish() {
      if (finished) return; finished = true;
      pre.classList.add('done');
      document.body.classList.remove('is-loading');
      document.body.classList.add('loaded');
      setTimeout(function () { pre.style.display = 'none'; }, 950);
    }
    function tick(now) {
      var p = clamp((now - start) / DUR, 0, 1);
      var e = 1 - Math.pow(1 - p, 2);
      if (bar) bar.style.width = (e * 100).toFixed(1) + '%';
      if (pct) pct.textContent = Math.round(e * 100) + '%';
      if (p < 1) requestAnimationFrame(tick); else setTimeout(finish, 140);
    }
    requestAnimationFrame(tick);
    if (document.readyState === 'complete') setTimeout(finish, 600);
    else window.addEventListener('load', function () { setTimeout(finish, 450); });
    setTimeout(finish, 2800); /* safety net */
  });

  /* ══════════════════════════════════════════════════════════════
     SCROLL · REVEAL · TOPBAR
     ══════════════════════════════════════════════════════════════ */
  safe('scroll', function () {
    var topbar = $('#topbar'), scrollBar = $('#scrollBar');
    function onScroll() {
      var doc = document.documentElement;
      var max = doc.scrollHeight - window.innerHeight;
      scrollP = max > 0 ? clamp(window.scrollY / max, 0, 1) : 0;
      if (scrollBar) scrollBar.style.width = (scrollP * 100).toFixed(2) + '%';
      if (topbar) topbar.classList.toggle('scrolled', window.scrollY > 30);
      doc.style.setProperty('--mood', smooth(0.18, 0.85, scrollP).toFixed(3));
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
  });

  safe('reveal', function () {
    var els = $$('[data-reveal]');
    if (reduced || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -6% 0px' });
    els.forEach(function (el) { io.observe(el); });
  });

  /* ══════════════════════════════════════════════════════════════
     POINTER — cursor, trail, magnetic, tilt, hero parallax
     ══════════════════════════════════════════════════════════════ */
  safe('pointer', function () {
    var heroContent = $('#heroContent');
    window.addEventListener('pointermove', function (e) {
      pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
      if (heroContent && finePointer && !reduced) {
        heroContent.style.transform = 'translate3d(' + (-pointer.tx * 9).toFixed(2) + 'px,' + (-pointer.ty * 6).toFixed(2) + 'px,0)';
      }
    }, { passive: true });
    window.addEventListener('pointerdown', function () { if (webglApi) webglApi.pulse(); });
  });

  safe('cursor', function () {
    if (!finePointer) return;
    var dot = $('#cursorDot'), ring = $('#cursorRing');
    if (!dot || !ring) return;
    document.documentElement.classList.add('has-cursor');
    var mx = -100, my = -100, rx = -100, ry = -100, visible = false;
    var lastTrailX = -100, lastTrailY = -100;

    window.addEventListener('pointermove', function (e) {
      mx = e.clientX; my = e.clientY;
      if (!visible) {
        visible = true; rx = mx; ry = my;
        dot.style.opacity = '1'; ring.style.opacity = '1';
      }
      var dx = mx - lastTrailX, dy = my - lastTrailY;
      if (dx * dx + dy * dy > 64) { lastTrailX = mx; lastTrailY = my; FX.trail(mx, my); }
    }, { passive: true });

    window.addEventListener('pointerdown', function (e) {
      FX.ring(e.clientX, e.clientY, '#ff2a8d');
    }, { passive: true });

    document.addEventListener('mouseover', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('a,button,[role="button"],.tilt,.shishi-wrap')) ring.classList.add('hover');
      else ring.classList.remove('hover');
    });

    (function loop() {
      rx = lerp(rx, mx, 0.18); ry = lerp(ry, my, 0.18);
      dot.style.transform = 'translate3d(' + mx + 'px,' + my + 'px,0) translate(-50%,-50%)';
      ring.style.transform = 'translate3d(' + rx.toFixed(1) + 'px,' + ry.toFixed(1) + 'px,0) translate(-50%,-50%)';
      requestAnimationFrame(loop);
    })();
  });

  safe('magnetic', function () {
    if (!finePointer || reduced) return;
    $$('.magnetic').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var dx = (e.clientX - (r.left + r.width / 2)) / r.width;
        var dy = (e.clientY - (r.top + r.height / 2)) / r.height;
        el.style.transform = 'translate(' + (dx * 8).toFixed(1) + 'px,' + (dy * 6).toFixed(1) + 'px)';
      });
      el.addEventListener('pointerleave', function () { el.style.transform = ''; });
    });
  });

  safe('tilt', function () {
    if (!finePointer || reduced) return;
    $$('[data-tilt]').forEach(function (el) {
      var max = 7;
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var px = clamp((e.clientX - r.left) / r.width, 0, 1);
        var py = clamp((e.clientY - r.top) / r.height, 0, 1);
        el.classList.add('is-tilt');
        el.style.transform = 'perspective(1100px) rotateX(' + ((0.5 - py) * max * 2).toFixed(2) + 'deg) rotateY(' + ((px - 0.5) * max * 2).toFixed(2) + 'deg) translateY(-3px)';
        el.style.setProperty('--gx', (px * 100).toFixed(1) + '%');
        el.style.setProperty('--gy', (py * 100).toFixed(1) + '%');
      });
      el.addEventListener('pointerleave', function () {
        el.classList.remove('is-tilt');
        el.style.transform = '';
      });
    });
  });

  /* ══════════════════════════════════════════════════════════════
     WEBGL — r158 crystal / halo / rings / particles / light beams
     ══════════════════════════════════════════════════════════════ */
  function init2DFallback(oldCanvas) {
    document.body.dataset.engine = 'canvas2d';
    var canvas = oldCanvas.cloneNode(false);
    if (oldCanvas.parentNode) oldCanvas.parentNode.replaceChild(canvas, oldCanvas);
    var ctx = canvas.getContext('2d');
    var w = 0, h = 0, dpr = 1;
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', function () { resize(); if (reduced) draw(0); });

    var t0 = (1 + Math.sqrt(5)) / 2;
    var raw = [[-1, t0, 0], [1, t0, 0], [-1, -t0, 0], [1, -t0, 0], [0, -1, t0], [0, 1, t0], [0, -1, -t0], [0, 1, -t0], [t0, 0, -1], [t0, 0, 1], [-t0, 0, -1], [-t0, 0, 1]];
    var nrm = Math.sqrt(1 + t0 * t0);
    var pts = raw.map(function (p) { return [p[0] / nrm, p[1] / nrm, p[2] / nrm]; });
    var edges = [];
    for (var i = 0; i < 12; i++) for (var j = i + 1; j < 12; j++) {
      var dd = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1], pts[i][2] - pts[j][2]);
      if (dd < 1.15) edges.push([i, j]);
    }
    var stars = [];
    for (var s = 0; s < 80; s++) stars.push({ x: Math.random(), y: Math.random(), r: .4 + Math.random() * 1.6, p: Math.random() * 6.28, sp: .4 + Math.random() * 1.4 });

    function draw(t) {
      ctx.clearRect(0, 0, w, h);
      var cx = w / 2, cy = h * 0.52, R = Math.min(w, h) * 0.21;
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 3.4);
      g.addColorStop(0, 'rgba(255,120,190,0.34)');
      g.addColorStop(.4, 'rgba(181,55,255,0.16)');
      g.addColorStop(1, 'rgba(13,1,4,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      for (var s = 0; s < stars.length; s++) {
        var st = stars[s];
        var a = .25 + .65 * Math.abs(Math.sin(t * st.sp + st.p));
        ctx.fillStyle = 'rgba(251,229,163,' + a.toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(st.x * w, st.y * h, st.r, 0, Math.PI * 2); ctx.fill();
      }
      var ay = t * 0.28 + pointer.x * 0.5, ax = Math.sin(t * 0.22) * 0.22 + pointer.y * 0.28;
      var cosY = Math.cos(ay), sinY = Math.sin(ay), cosX = Math.cos(ax), sinX = Math.sin(ax);
      var proj = pts.map(function (p) {
        var x1 = p[0] * cosY - p[2] * sinY;
        var z1 = p[0] * sinY + p[2] * cosY;
        var y1 = p[1] * cosX - z1 * sinX;
        var z2 = p[1] * sinX + z1 * cosX;
        var persp = 1 / (1 + z2 * 0.35);
        return [cx + x1 * R * persp, cy + y1 * R * persp, z2];
      });
      ctx.lineWidth = 1.25;
      for (var e = 0; e < edges.length; e++) {
        var a1 = proj[edges[e][0]], b1 = proj[edges[e][1]];
        var depth = (a1[2] + b1[2]) / 2;
        ctx.strokeStyle = depth > 0 ? 'rgba(255,90,168,0.42)' : 'rgba(251,229,163,0.72)';
        ctx.beginPath(); ctx.moveTo(a1[0], a1[1]); ctx.lineTo(b1[0], b1[1]); ctx.stroke();
      }
      for (var k = 0; k < proj.length; k++) {
        ctx.fillStyle = 'rgba(255,220,235,0.9)';
        ctx.beginPath(); ctx.arc(proj[k][0], proj[k][1], 2.2, 0, Math.PI * 2); ctx.fill();
      }
      // orbiting gems
      for (var q = 0; q < 3; q++) {
        var oa = t * (0.9 + q * 0.3) + q * 2.1;
        var ox = cx + Math.cos(oa) * R * (1.55 + q * 0.22);
        var oy = cy + Math.sin(oa) * R * (0.5 + q * 0.1);
        ctx.fillStyle = ['#ff2a8d', '#00f2fe', '#fbe5a3'][q];
        ctx.beginPath(); ctx.arc(ox, oy, 2.4, 0, Math.PI * 2); ctx.fill();
      }
    }

    if (reduced) draw(0);
    else {
      (function loop(now) {
        pointer.x = lerp(pointer.x, pointer.tx, 0.05);
        pointer.y = lerp(pointer.y, pointer.ty, 0.05);
        draw(now / 1000);
        requestAnimationFrame(loop);
      })(0);
    }
  }

  function supportsWebGL() {
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (e) { return false; }
  }

  function initWebGL() {
    var canvas = $('#bgCanvas');
    if (!canvas) return;
    var THREE = window.THREE;
    var renderer = null;
    if (THREE && supportsWebGL()) {
      try {
        renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: !isSmall(), powerPreference: 'high-performance' });
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSmall() ? 1.5 : 1.75));
        renderer.setSize(window.innerWidth, window.innerHeight, false);
      } catch (e) { renderer = null; }
    }
    if (!renderer) { init2DFallback(canvas); return; }
    document.body.dataset.engine = 'webgl';

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(0, 0, isSmall() ? 8.4 : 6.6);

    var world = new THREE.Group();
    scene.add(world);
    if (isSmall()) world.scale.setScalar(0.82);

    /* ── crystal ── */
    var geo = new THREE.IcosahedronGeometry(1.32, 1);
    if (geo.index) geo = geo.toNonIndexed();
    geo.computeVertexNormals(); /* flat facet normals */
    var uniforms = { uTime: { value: 0 }, uPulse: { value: 0 }, uMood: { value: 0 } };
    var crystalMat = new THREE.ShaderMaterial({
      uniforms: uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      vertexShader: [
        'uniform float uTime;',
        'uniform float uPulse;',
        'varying vec3 vNormal;',
        'varying vec3 vViewDir;',
        'varying vec3 vPos;',
        'varying float vNoise;',
        'void main() {',
        '  vec3 pos = position;',
        '  float n = sin(pos.x * 3.1 + uTime * 0.8) * sin(pos.y * 3.4 - uTime * 0.6) * sin(pos.z * 3.2 + uTime * 0.7);',
        '  vNoise = n;',
        '  pos += normal * n * (0.035 + uPulse * 0.14);',
        '  vec4 mv = modelViewMatrix * vec4(pos, 1.0);',
        '  vNormal = normalize(normalMatrix * normal);',
        '  vViewDir = normalize(-mv.xyz);',
        '  vPos = position;',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime;',
        'uniform float uPulse;',
        'uniform float uMood;',
        'varying vec3 vNormal;',
        'varying vec3 vViewDir;',
        'varying vec3 vPos;',
        'varying float vNoise;',
        'void main() {',
        '  vec3 n = normalize(vNormal);',
        '  vec3 v = normalize(vViewDir);',
        '  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.2);',
        '  float inner = 0.5 + 0.5 * sin(vNoise * 5.0 + uTime * 1.1 + vPos.y * 2.5);',
        '  vec3 gold = vec3(0.984, 0.898, 0.639);',
        '  vec3 pink = vec3(1.0, 0.165, 0.553);',
        '  vec3 purple = vec3(0.71, 0.216, 1.0);',
        '  vec3 cyan = vec3(0.0, 0.949, 0.996);',
        '  vec3 rose = vec3(1.0, 0.55, 0.66);',
        '  vec3 a = mix(gold, pink, smoothstep(0.2, 0.8, inner));',
        '  vec3 b = mix(purple, cyan, smoothstep(0.2, 0.8, inner));',
        '  vec3 base = mix(a, b, uMood);',
        '  base = mix(base, rose, smoothstep(0.72, 1.0, uMood) * 0.55);',
        '  vec3 ldir = normalize(vec3(0.45, 0.75, 0.55));',
        '  float diff = 0.32 + 0.68 * max(dot(n, ldir), 0.0);',
        '  vec3 col = base * diff * 0.55;',
        '  vec3 rim = mix(gold, cyan, uMood);',
        '  col += rim * fres * (1.25 + uPulse * 2.2);',
        '  col.r += fres * uMood * 0.3;',
        '  col.b += fres * (1.0 - uMood) * 0.2;',
        '  float sp = pow(max(0.0, sin(vPos.x * 15.0 + uTime * 2.1) * sin(vPos.y * 15.0 - uTime * 1.7) * sin(vPos.z * 13.0 + uTime * 1.3)), 14.0);',
        '  col += vec3(1.0, 0.95, 0.9) * sp * 0.85;',
        '  float alpha = clamp(0.62 + fres * 0.4, 0.0, 0.96);',
        '  gl_FragColor = vec4(col, alpha);',
        '}'
      ].join('\n')
    });
    var crystal = new THREE.Mesh(geo, crystalMat);
    crystal.renderOrder = 2;
    world.add(crystal);

    /* ── wire shells ── */
    var wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.64, 1)),
      new THREE.LineBasicMaterial({ color: 0xd4af37, transparent: true, opacity: 0.34 })
    );
    world.add(wire);
    var wire2 = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(2.08, 0)),
      new THREE.LineBasicMaterial({ color: 0xff5aa8, transparent: true, opacity: 0.2 })
    );
    world.add(wire2);

    /* ── glow textures ── */
    function radialTexture(stops) {
      var c = document.createElement('canvas'); c.width = 256; c.height = 256;
      var x = c.getContext('2d');
      var g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
      for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
      x.fillStyle = g; x.fillRect(0, 0, 256, 256);
      var tex = new THREE.CanvasTexture(c);
      return tex;
    }
    function dotTexture() {
      var c = document.createElement('canvas'); c.width = 64; c.height = 64;
      var x = c.getContext('2d');
      var g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.65)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(c);
    }
    function beamTexture() {
      var c = document.createElement('canvas'); c.width = 128; c.height = 512;
      var x = c.getContext('2d');
      var gv = x.createLinearGradient(0, 0, 0, 512);
      gv.addColorStop(0, 'rgba(255,230,245,0.85)');
      gv.addColorStop(0.55, 'rgba(255,140,210,0.28)');
      gv.addColorStop(1, 'rgba(255,42,141,0)');
      x.fillStyle = gv; x.fillRect(0, 0, 128, 512);
      x.globalCompositeOperation = 'destination-in';
      var gh = x.createLinearGradient(0, 0, 128, 0);
      gh.addColorStop(0, 'rgba(0,0,0,0)'); gh.addColorStop(0.5, 'rgba(0,0,0,1)'); gh.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = gh; x.fillRect(0, 0, 128, 512);
      return new THREE.CanvasTexture(c);
    }

    /* ── halo sprites ── */
    var haloTex = radialTexture([[0, 'rgba(255,200,230,0.95)'], [0.32, 'rgba(255,90,170,0.4)'], [0.65, 'rgba(181,55,255,0.12)'], [1, 'rgba(255,42,141,0)']]);
    var halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
    halo.scale.set(8.2, 8.2, 1); halo.position.set(0, 0, -1.6);
    world.add(halo);
    var halo2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.3, color: 0x66e6ff }));
    halo2.scale.set(5.5, 5.5, 1); halo2.position.set(0.6, -0.4, -1.2);
    world.add(halo2);

    /* ── orbital rings + gems ── */
    var ringDefs = [
      { r: 2.05, color: 0xfbe5a3, op: 0.62, rot: [1.15, 0.2, 0.15], speed: 0.32 },
      { r: 2.45, color: 0xff2a8d, op: 0.45, rot: [1.45, -0.35, 0.5], speed: -0.24 },
      { r: 1.78, color: 0x00f2fe, op: 0.35, rot: [1.25, 0.55, -0.35], speed: 0.42 }
    ];
    var rings = [];
    ringDefs.forEach(function (d, i) {
      var g = new THREE.Group();
      g.rotation.set(d.rot[0], d.rot[1], d.rot[2]);
      var spin = new THREE.Group();
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(d.r, 0.007, 6, 200),
        new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: d.op })
      );
      spin.add(ring);
      var gemGeo = new THREE.OctahedronGeometry(0.075, 0);
      for (var k = 0; k < 2; k++) {
        var gem = new THREE.Mesh(gemGeo, new THREE.MeshBasicMaterial({ color: d.color }));
        var a = k * Math.PI + i;
        gem.position.set(Math.cos(a) * d.r, Math.sin(a) * d.r, 0);
        spin.add(gem);
      }
      g.add(spin);
      g.userData.spin = spin;
      g.userData.speed = d.speed;
      world.add(g);
      rings.push(g);
    });

    /* ── particle fields ── */
    var dotTex = dotTexture();
    var small = isSmall();
    var P_COUNT = small ? 170 : 420;
    var pPos = new Float32Array(P_COUNT * 3);
    var pCol = new Float32Array(P_COUNT * 3);
    var palette = [[0.98, 0.90, 0.64], [1, 0.27, 0.60], [0.71, 0.30, 1], [0.1, 0.95, 1], [1, 0.94, 0.90]];
    for (var pi = 0; pi < P_COUNT; pi++) {
      var rad = 2.6 + Math.pow(Math.random(), 0.7) * 7.5;
      var th = Math.random() * Math.PI * 2;
      var ph = Math.acos(2 * Math.random() - 1);
      pPos[pi * 3] = rad * Math.sin(ph) * Math.cos(th);
      pPos[pi * 3 + 1] = rad * Math.sin(ph) * Math.sin(th) * 0.72;
      pPos[pi * 3 + 2] = rad * Math.cos(ph) * 0.6 - 1.5;
      var c = palette[(Math.random() * palette.length) | 0];
      pCol[pi * 3] = c[0]; pCol[pi * 3 + 1] = c[1]; pCol[pi * 3 + 2] = c[2];
    }
    var pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
    var points = new THREE.Points(pGeo, new THREE.PointsMaterial({
      size: small ? 0.12 : 0.085, map: dotTex, vertexColors: true, transparent: true,
      opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
    }));
    world.add(points);

    var F_COUNT = small ? 16 : 34;
    var fBase = new Float32Array(F_COUNT * 3);
    var fPos = new Float32Array(F_COUNT * 3);
    var fPhase = new Float32Array(F_COUNT);
    for (var fi = 0; fi < F_COUNT; fi++) {
      fBase[fi * 3] = (Math.random() - 0.5) * 12;
      fBase[fi * 3 + 1] = (Math.random() - 0.5) * 6;
      fBase[fi * 3 + 2] = -2 + Math.random() * 5;
      fPos[fi * 3] = fBase[fi * 3]; fPos[fi * 3 + 1] = fBase[fi * 3 + 1]; fPos[fi * 3 + 2] = fBase[fi * 3 + 2];
      fPhase[fi] = Math.random() * Math.PI * 2;
    }
    var fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    var fireflies = new THREE.Points(fGeo, new THREE.PointsMaterial({
      size: small ? 0.3 : 0.26, map: dotTex, color: 0xfbe5a3, transparent: true,
      opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true
    }));
    world.add(fireflies);

    /* ── volumetric light beams ── */
    var beamTex = beamTexture();
    var beams = [];
    [[-1.5, -0.32, 0.9], [1.4, 0.26, 0.8], [0.1, 0.03, 1.05]].forEach(function (b, i) {
      var m = new THREE.Mesh(
        new THREE.PlaneGeometry(1.7, 12),
        new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd0ea, side: THREE.DoubleSide })
      );
      m.position.set(b[0], 0.6, -2.6 - i * 0.2);
      m.rotation.z = b[1];
      m.scale.setScalar(b[2]);
      m.userData.baseRot = b[1];
      world.add(m); beams.push(m);
    });

    /* ── animation ── */
    var time = 0, last = performance.now(), pulse = 0, mood = 0;
    var running = true;

    function updateUniforms(dt) {
      time += dt;
      pointer.x = lerp(pointer.x, pointer.tx, 0.05);
      pointer.y = lerp(pointer.y, pointer.ty, 0.05);
      pulse *= 0.93;
      uniforms.uTime.value = time;
      uniforms.uPulse.value = pulse;
      var moodTarget = smooth(0.12, 0.72, scrollP);
      mood = lerp(mood, moodTarget, 0.05);
      uniforms.uMood.value = mood;

      crystal.rotation.y = time * 0.22;
      crystal.rotation.x = Math.sin(time * 0.3) * 0.12;
      crystallineScale(time);
      wire.rotation.y = -time * 0.12; wire.rotation.z = time * 0.05;
      wire2.rotation.y = time * 0.08; wire2.rotation.x = time * 0.05;
      for (var r = 0; r < rings.length; r++) rings[r].userData.spin.rotation.z += dt * rings[r].userData.speed;
      halo.material.opacity = 0.7 + Math.sin(time * 1.4) * 0.1 + pulse * 0.4;
      halo2.material.opacity = 0.24 + Math.sin(time * 0.9 + 1) * 0.06;
      points.rotation.y = time * 0.02;
      points.rotation.z = Math.sin(time * 0.1) * 0.05;
      for (var f = 0; f < F_COUNT; f++) {
        fPos[f * 3] = fBase[f * 3] + Math.sin(time * 0.3 + fPhase[f] * 1.7) * 0.4;
        fPos[f * 3 + 1] = fBase[f * 3 + 1] + Math.sin(time * 0.7 + fPhase[f]) * 0.3;
      }
      fGeo.attributes.position.needsUpdate = true;
      fireflies.material.opacity = 0.45 + Math.sin(time * 1.1) * 0.12;
      for (var bi = 0; bi < beams.length; bi++) {
        beams[bi].rotation.z = beams[bi].userData.baseRot + Math.sin(time * 0.35 + bi) * 0.05;
        beams[bi].material.opacity = 0.42 + Math.sin(time * 0.6 + bi * 1.4) * 0.1;
      }
      world.rotation.y = pointer.x * 0.45;
      world.rotation.x = pointer.y * 0.22 - 0.04 + Math.sin(time * 0.4) * 0.02;
      world.position.y = scrollP * 1.9;
    }
    function crystallineScale(t) {
      var s = 1 + Math.sin(t * 1.6) * 0.02 + pulse * 0.07;
      crystal.scale.setScalar(s);
    }

    function frame(now) {
      if (!running) return;
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      updateUniforms(dt);
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
    }

    function renderStatic() {
      uniforms.uTime.value = 1.2;
      uniforms.uMood.value = smooth(0.12, 0.72, scrollP);
      world.rotation.set(-0.04, 0.28, 0);
      world.position.y = scrollP * 1.9;
      renderer.render(scene, camera);
    }

    function onResize() {
      var w = window.innerWidth, h = window.innerHeight;
      camera.aspect = w / h;
      camera.fov = isSmall() ? 46 : 42;
      camera.position.z = isSmall() ? 8.4 : 6.6;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSmall() ? 1.5 : 1.75));
      renderer.setSize(w, h, false);
      if (reduced) renderStatic();
    }
    window.addEventListener('resize', onResize);

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { running = false; }
      else if (!reduced && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
    });

    if (reduced) renderStatic();
    else requestAnimationFrame(frame);

    webglApi = { pulse: function () { if (!reduced) pulse = 1; } };
  }

  safe('webgl', initWebGL);

  /* ══════════════════════════════════════════════════════════════
     SOUND TOGGLE
     ══════════════════════════════════════════════════════════════ */
  safe('soundToggle', function () {
    var btn = $('#soundToggle'), label = $('#soundLabel');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var on = Sound.toggle();
      btn.classList.toggle('on', !!on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? '배경 사운드 끄기' : '배경 사운드 켜기');
      if (label) label.textContent = on ? 'SOUND ON' : 'SOUND OFF';
    });
  });

  /* ══════════════════════════════════════════════════════════════
     04 · LUCKY CAPSULE GACHA
     ══════════════════════════════════════════════════════════════ */
  safe('gacha', function () {
    var machine = $('#gachaMachine'), btn = $('#gachaBtn'), crank = $('#crank'), drop = $('#capsuleDrop');
    var empty = $('#resultEmpty'), card = $('#resultCard'), img = $('#resultImg'), nameEl = $('#resultName');
    var priceEl = $('#resultPrice'), linkEl = $('#resultLink'), historyEl = $('#resultHistory');
    if (!machine || !btn) return;

    var PRODUCTS = [
      { name: '퍼글러 인형', price: '24,900₩', img: 'item1.jpg', url: 'https://naver.me/xB7KN3wD', color: '#ff2a8d' },
      { name: '치이카와 피그어', price: '19,900₩', img: 'item2.jpg', url: 'https://naver.me/GGGgapVq', color: '#d4af37' }
    ];
    var busy = false, last = -1, counts = [0, 0], crankRot = 0;

    function pull() {
      if (busy) return;
      busy = true; btn.disabled = true;
      Sound.ensure(); Sound.click();

      machine.classList.remove('dropping');
      void machine.offsetWidth;
      machine.classList.add('shaking');
      crankRot += 360;
      if (crank) crank.style.transform = 'rotate(' + crankRot + 'deg)';

      setTimeout(function () {
        machine.classList.remove('shaking');
        var pick = Math.random() < 0.5 ? 0 : 1;
        if (pick === last) pick = 1 - pick;
        last = pick;
        var p = PRODUCTS[pick];
        if (drop) drop.style.setProperty('--drop', p.color);
        machine.classList.add('dropping');
        setTimeout(function () { Sound.sparkle(); FX.ring(window.innerWidth / 2, window.innerHeight / 2, p.color); }, 420);

        setTimeout(function () {
          if (empty) empty.hidden = true;
          if (card) { card.hidden = false; card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop'); }
          if (img) { img.src = p.img; img.alt = p.name; }
          if (nameEl) nameEl.textContent = p.name;
          if (priceEl) priceEl.textContent = p.price;
          if (linkEl) linkEl.href = p.url;
          counts[pick]++;
          if (historyEl) historyEl.textContent = '오늘의 기록 · 퍼글러 인형 ×' + counts[0] + ' · 치이카와 피그어 ×' + counts[1];

          var r = card ? card.getBoundingClientRect() : { left: window.innerWidth / 2 - 100, top: window.innerHeight / 2 - 100, width: 200, height: 200 };
          FX.burst(r.left + r.width / 2, r.top + Math.min(r.height * 0.4, 240), 54, 9.5);
          setTimeout(function () { busy = false; btn.disabled = false; }, 320);
        }, 780);
      }, 640);
    }

    btn.addEventListener('click', pull);
    if (crank) crank.addEventListener('click', pull);
    machine.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pull(); }
    });
  });

  /* ══════════════════════════════════════════════════════════════
     05 · CRT TV — standby canvas + lazy YouTube
     ══════════════════════════════════════════════════════════════ */
  safe('tv', function () {
    var canvas = $('#tvCanvas'), host = $('#tvFrameHost'), osd = $('#tvOsd'), hint = $('#tvHint'), stat = $('#tvStatic');
    var powerBtn = $('#tvPowerBtn'), led = $('#tvPowerLed'), chUnit = $('#channelKnobUnit'), volUnit = $('#volumeKnobUnit');
    var chKnob = $('#channelKnob'), volKnob = $('#volumeKnob');
    var fb = $('#tvFallback'), fbTitle = $('#tvFallbackTitle'), fbLink = $('#tvFallbackLink');
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var W = 320, H = 200;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.imageSmoothingEnabled = false;

    var CH = [
      { id: 'S7y0a8pDKUQ', label: 'CH-01 · CYBER GOTHIC BGM' },
      { id: '5qap5aO4i9A', label: 'CH-02 · LO-FI CHILL BEATS' },
      { id: 'jfKfPfyJRdk', label: 'CH-03 · MIDNIGHT SYNTH' }
    ];
    var chIdx = 0, on = false, vol = 75, chRot = 0, volRot = 0;
    var player = null, apiPromise = null, osdTimer = null;

    var stars = [];
    for (var i = 0; i < 46; i++) stars.push({ x: Math.random() * W, y: Math.random() * H * 0.55, r: Math.random() * 1.1 + 0.3, p: Math.random() * 6.28, s: 1 + Math.random() * 2 });
    var rain = [];
    for (var j = 0; j < 70; j++) rain.push({ x: Math.random() * W, y: Math.random() * H, l: 4 + Math.random() * 8, s: 90 + Math.random() * 90, o: 0.1 + Math.random() * 0.3 });
    var wins = [[142, 86], [148, 104], [226, 90], [40, 124], [82, 124], [210, 116], [152, 120]];

    function roundRectPath(c, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    }

    function drawStandby(t) {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#0d0210'); g.addColorStop(0.45, '#2a0818'); g.addColorStop(0.75, '#3d0c22'); g.addColorStop(1, '#12030a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

      for (var s = 0; s < stars.length; s++) {
        var st = stars[s];
        var a = 0.3 + 0.7 * Math.abs(Math.sin(t * st.s + st.p));
        ctx.fillStyle = 'rgba(251,229,163,' + a.toFixed(2) + ')';
        ctx.fillRect(st.x, st.y, st.r, st.r);
      }
      // moon
      var mx = 240, my = 50;
      var mg = ctx.createRadialGradient(mx, my, 2, mx, my, 48);
      mg.addColorStop(0, 'rgba(251,229,163,0.55)'); mg.addColorStop(0.35, 'rgba(255,120,190,0.16)'); mg.addColorStop(1, 'rgba(255,42,141,0)');
      ctx.fillStyle = mg; ctx.fillRect(mx - 50, my - 50, 100, 100);
      ctx.fillStyle = '#fbe5a3'; ctx.beginPath(); ctx.arc(mx, my, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1d0613'; ctx.beginPath(); ctx.arc(mx + 8, my - 5, 13, 0, Math.PI * 2); ctx.fill();

      // gothic castle silhouette
      ctx.fillStyle = '#070106';
      ctx.beginPath();
      ctx.moveTo(0, H);
      ctx.lineTo(0, 138); ctx.lineTo(26, 138); ctx.lineTo(26, 118); ctx.lineTo(38, 118); ctx.lineTo(38, 104); ctx.lineTo(46, 84); ctx.lineTo(54, 104); ctx.lineTo(54, 122);
      ctx.lineTo(78, 122); ctx.lineTo(78, 110); ctx.lineTo(96, 110); ctx.lineTo(96, 128); ctx.lineTo(128, 128); ctx.lineTo(128, 96); ctx.lineTo(140, 96); ctx.lineTo(140, 70); ctx.lineTo(148, 46); ctx.lineTo(156, 70); ctx.lineTo(156, 96);
      ctx.lineTo(178, 96); ctx.lineTo(178, 120); ctx.lineTo(204, 120); ctx.lineTo(204, 106); ctx.lineTo(216, 106); ctx.lineTo(216, 86); ctx.lineTo(224, 64); ctx.lineTo(232, 86); ctx.lineTo(232, 112);
      ctx.lineTo(262, 112); ctx.lineTo(262, 132); ctx.lineTo(292, 132); ctx.lineTo(292, 118); ctx.lineTo(304, 118); ctx.lineTo(304, 140); ctx.lineTo(320, 140);
      ctx.lineTo(320, H);
      ctx.closePath(); ctx.fill();

      for (var wi = 0; wi < wins.length; wi++) {
        var fl = 0.45 + 0.55 * Math.abs(Math.sin(t * (1.4 + wi * 0.3) + wi));
        ctx.fillStyle = 'rgba(251,229,163,' + (fl * 0.85).toFixed(2) + ')';
        ctx.fillRect(wins[wi][0], wins[wi][1], 3, 5);
      }
      // fog
      var fog = ctx.createLinearGradient(0, 128, 0, H);
      fog.addColorStop(0, 'rgba(90,20,50,0)'); fog.addColorStop(1, 'rgba(150,45,95,0.34)');
      ctx.fillStyle = fog; ctx.fillRect(0, 128, W, H - 128);

      // rain
      ctx.strokeStyle = 'rgba(200,220,255,0.45)'; ctx.lineWidth = 0.6;
      for (var ri = 0; ri < rain.length; ri++) {
        var rn = rain[ri];
        rn.y += rn.s * 0.016; rn.x -= rn.s * 0.004;
        if (rn.y > H) { rn.y = -10; rn.x = Math.random() * W; }
        ctx.globalAlpha = rn.o;
        ctx.beginPath(); ctx.moveTo(rn.x, rn.y); ctx.lineTo(rn.x - rn.l * 0.25, rn.y + rn.l); ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // bottom bar text
      ctx.fillStyle = 'rgba(5,1,3,0.55)'; ctx.fillRect(0, 168, W, 32);
      var blink = 0.45 + 0.55 * Math.abs(Math.sin(t * 2.2));
      ctx.textAlign = 'left';
      ctx.font = '17px "VT323", monospace';
      ctx.fillStyle = 'rgba(0,255,157,' + blink.toFixed(2) + ')';
      ctx.fillText('S T A N D B Y', 14, 190);
    }

    var tvVisible = true, lastDraw = 0;
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { tvVisible = en[0].isIntersecting; }, { threshold: 0.05 }).observe(canvas);
    }
    function loop(now) {
      requestAnimationFrame(loop);
      if (on || !tvVisible) return;
      if (now - lastDraw < 40) return;
      lastDraw = now;
      drawStandby(now / 1000);
    }
    if (reduced) drawStandby(0.5); else { drawStandby(0); requestAnimationFrame(loop); }

    function flashStatic() {
      if (!stat) return;
      stat.style.opacity = '0.85';
      setTimeout(function () { stat.style.opacity = '0'; }, 180);
    }
    function showFallback() {
      if (!fb) return;
      if (fbTitle) fbTitle.textContent = CH[chIdx].label;
      if (fbLink) fbLink.href = 'https://www.youtube.com/watch?v=' + CH[chIdx].id;
      fb.hidden = false;
    }
    function hideFallback() { if (fb) fb.hidden = true; }
    function currentStandbyLabel() { return CH[chIdx].label.split(' · ')[0] + ' · STANDBY'; }
    function setOsd(txt, restoreMs) {
      if (!osd) return;
      osd.textContent = txt;
      if (osdTimer) clearTimeout(osdTimer);
      if (restoreMs) {
        osdTimer = setTimeout(function () {
          if (on) osd.textContent = CH[chIdx].label;
          else osd.textContent = currentStandbyLabel();
        }, restoreMs);
      }
    }

    function loadApi() {
      if (window.YT && window.YT.Player) return Promise.resolve();
      if (apiPromise) return apiPromise;
      apiPromise = new Promise(function (resolve, reject) {
        var prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = function () { if (typeof prev === 'function') { try { prev(); } catch (e) {} } resolve(); };
        var s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        s.async = true;
        s.onerror = function () { reject(new Error('YT API load failed')); };
        document.head.appendChild(s);
        setTimeout(function () { if (!(window.YT && window.YT.Player)) reject(new Error('YT API timeout')); }, 9000);
      }).catch(function (err) { apiPromise = null; throw err; });
      return apiPromise;
    }

    function destroyPlayer() {
      try { if (player && typeof player.destroy === 'function') player.destroy(); } catch (e) {}
      player = null;
      if (host) { host.innerHTML = ''; host.classList.remove('on'); }
    }

    function createPlayer() {
      if (!host) return;
      host.innerHTML = '<div id="yt-player"></div>';
      host.classList.add('on');
      player = new window.YT.Player('yt-player', {
        width: '100%', height: '100%', videoId: CH[chIdx].id,
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, iv_load_policy: 3, rel: 0, loop: 1, playlist: CH[chIdx].id, playsinline: 1 },
        events: {
          onReady: function (e) {
            try { e.target.unMute(); e.target.setVolume(vol); e.target.playVideo(); } catch (err) {}
            setOsd(CH[chIdx].label, 2200);
            hideFallback();
            setTimeout(function () {
              if (!on || !player) return;
              try {
                var st = player.getPlayerState();
                /* -1(시작 전) / 5(예약) / 0(종료) → 재생 불가로 보고 YouTube 직접 열기 안내 */
                if (st === -1 || st === 5 || st === 0) showFallback();
              } catch (err) {}
            }, 4500);
          },
          onError: function () { setOsd('SIGNAL ERROR · TRY OTHER CH', 0); showFallback(); }
        }
      });
    }

    function togglePower() {
      if (!on) {
        on = true;
        if (led) led.classList.add('active');
        if (hint) hint.classList.add('off');
        hideFallback();
        flashStatic(); Sound.click();
        canvas.style.visibility = 'hidden';
        setOsd(CH[chIdx].label + ' · TUNING', 0);
        loadApi().then(function () {
          if (!on) return;
          if (player) destroyPlayer();
          createPlayer();
        }).catch(function () {
          setOsd('OFFLINE · SIGNAL LOST', 0);
          showFallback();
        });
      } else {
        on = false;
        if (led) led.classList.remove('active');
        if (hint) hint.classList.remove('off');
        hideFallback();
        destroyPlayer();
        canvas.style.visibility = 'visible';
        setOsd(currentStandbyLabel(), 0);
        Sound.click();
        if (!reduced) drawStandby(performance.now() / 1000);
      }
    }

    function nextChannel() {
      chIdx = (chIdx + 1) % CH.length;
      chRot += 45;
      if (chKnob) chKnob.style.transform = 'rotate(' + chRot + 'deg)';
      hideFallback();
      Sound.click(); flashStatic();
      if (on && player) {
        setOsd(CH[chIdx].label, 2200);
        try {
          player.loadVideoById({ videoId: CH[chIdx].id, startSeconds: 0 });
          player.playVideo();
        } catch (e) {}
      } else {
        setOsd(currentStandbyLabel(), 1600);
      }
    }

    function nextVolume() {
      vol = vol >= 100 ? 25 : vol + 25;
      volRot += 45;
      if (volKnob) volKnob.style.transform = 'rotate(' + volRot + 'deg)';
      Sound.click();
      try { if (player && typeof player.setVolume === 'function') player.setVolume(vol); } catch (e) {}
      setOsd('VOL: ' + vol + '% [' + new Array(Math.round(vol / 20) + 1).join('█') + ']', 1600);
    }

    function bindActivate(el, fn) {
      if (!el) return;
      el.addEventListener('click', fn);
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); }
      });
    }
    bindActivate(powerBtn, togglePower);
    bindActivate(chUnit, nextChannel);
    bindActivate(volUnit, nextVolume);
  });

  /* ══════════════════════════════════════════════════════════════
     06 · SHISHI-ODOSHI 3.0
     ══════════════════════════════════════════════════════════════ */
  safe('shishi', function () {
    var wrap = $('#shishiWidget'), cv = $('#shishiCanvas'), countEl = $('#cleansedCount');
    if (!wrap || !cv) return;
    var ctx = cv.getContext('2d');
    var W = 0, H = 0, dpr = 1;
    var cx = 0, pivotY = 0, tubeLen = 0, tubeH = 0, pondX = 0, pondY = 0, pondRX = 0, pondRY = 0;
    var level = 0.3, angle = 0, tipping = false, tiltingBack = false, cleansed = 0, t = 0, last = 0;
    var drops = [], ripples = [], flies = [];
    var visible = true;

    function layout() {
      W = wrap.clientWidth || 600;
      H = window.innerWidth < 760 ? 210 : 240;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr);
      cv.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cx = W * 0.46; pivotY = H * 0.32;
      tubeLen = Math.min(W * 0.46, 330); tubeH = Math.max(22, tubeLen * 0.085);
      pondX = cx + tubeLen * 0.56; pondY = H * 0.83;
      pondRX = Math.min(W * 0.3, 220); pondRY = Math.min(H * 0.09, 28);
      if (!flies.length) {
        for (var i = 0; i < 14; i++) flies.push({ x: Math.random(), y: 0.2 + Math.random() * 0.6, p: Math.random() * 6.28, s: 0.25 + Math.random() * 0.5, r: 1 + Math.random() * 1.6 });
      }
    }
    layout();
    window.addEventListener('resize', layout);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; }, { threshold: 0.05 }).observe(cv);
    }

    function rr(x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function emitSplash() {
      for (var i = 0; i < 26; i++) {
        var a = -Math.PI * (0.15 + Math.random() * 0.7);
        var sp = 70 + Math.random() * 160;
        drops.push({ x: pondX + (Math.random() - 0.5) * 30, y: pondY - 4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: 0.5 + Math.random() * 0.5, max: 1, r: 1.2 + Math.random() * 2 });
      }
      ripples.push({ r: 6, maxR: pondRX * 0.95, life: 1, max: 1 });
    }
    function emitPourDrop() {
      drops.push({ x: pondX + (Math.random() - 0.5) * 24, y: pondY - 6, vx: (Math.random() - 0.5) * 60, vy: -60 - Math.random() * 70, life: 0.4 + Math.random() * 0.3, max: 0.7, r: 1 + Math.random() * 1.6 });
    }
    function startTip() {
      if (tipping) return;
      tipping = true;
      cleansed++;
      if (countEl) countEl.textContent = String(cleansed);
      Sound.thock();
      emitSplash();
    }

    function update(dt) {
      t += dt;
      if (!tipping) {
        if (angle > 0) {
          angle = Math.max(0, angle - dt * 2.4);
          if (angle === 0) tiltingBack = false;
        } else if (!reduced) {
          level = Math.min(1, level + dt * 0.19);
          if (level >= 1) startTip();
        }
        if (level >= 1 && !tipping) startTip();
      } else {
        angle = Math.min(0.84, angle + dt * 2.5);
        if (angle > 0.5) {
          level = Math.max(0, level - dt * 2.6);
          if (Math.random() < dt * 55) emitPourDrop();
          if (angle >= 0.82 && level <= 0.03) {
            level = 0;
            tipping = false; tiltingBack = true;
            ripples.push({ r: 4, maxR: pondRX * 0.7, life: 0.8, max: 0.8 });
          }
        }
      }
      for (var i = drops.length - 1; i >= 0; i--) {
        var d = drops[i];
        d.vy += 420 * dt;
        d.x += d.vx * dt; d.y += d.vy * dt;
        d.life -= dt;
        if (d.life <= 0) drops.splice(i, 1);
      }
      for (var k = ripples.length - 1; k >= 0; k--) {
        var rp = ripples[k];
        rp.r = lerp(rp.r, rp.maxR, dt * 3.2);
        rp.life -= dt * 0.85;
        if (rp.life <= 0) ripples.splice(k, 1);
      }
    }

    function render() {
      ctx.clearRect(0, 0, W, H);
      var L = tubeLen, th = tubeH;

      // ── pond ──
      var pg = ctx.createRadialGradient(pondX, pondY - 4, 2, pondX, pondY, pondRX);
      pg.addColorStop(0, 'rgba(0,120,170,0.42)');
      pg.addColorStop(0.55, 'rgba(12,40,80,0.42)');
      pg.addColorStop(1, 'rgba(13,1,4,0.15)');
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.ellipse(pondX, pondY, pondRX, pondRY, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(212,175,55,0.35)'; ctx.lineWidth = 1.4; ctx.stroke();
      // moon reflection
      var mg = ctx.createLinearGradient(pondX - 40, pondY - pondRY, pondX + 40, pondY + pondRY);
      mg.addColorStop(0, 'rgba(251,229,163,0)'); mg.addColorStop(0.5, 'rgba(251,229,163,0.22)'); mg.addColorStop(1, 'rgba(251,229,163,0)');
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.ellipse(pondX + Math.sin(t * 1.2) * 6, pondY - 2, pondRX * 0.42, pondRY * 0.32, 0, 0, Math.PI * 2); ctx.fill();
      // ripples
      for (var ri = 0; ri < ripples.length; ri++) {
        var rp = ripples[ri], a = clamp(rp.life / rp.max, 0, 1);
        ctx.strokeStyle = 'rgba(140,245,255,' + (a * 0.6).toFixed(2) + ')';
        ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(pondX, pondY - 3, Math.min(rp.r, pondRX), Math.min(rp.r, pondRX) * (pondRY / pondRX), 0, 0, Math.PI * 2); ctx.stroke();
      }
      // two stones
      [[pondX - pondRX * 0.72, pondY + 2, 26, 13], [pondX + pondRX * 0.78, pondY + 6, 20, 10]].forEach(function (s, i) {
        ctx.fillStyle = '#180a12';
        ctx.beginPath(); ctx.ellipse(s[0], s[1], s[2], s[3], 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(212,175,55,0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.strokeStyle = 'rgba(92,140,70,0.55)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.ellipse(s[0] - 3, s[1] - 4, s[2] * 0.55, s[3] * 0.5, 0, Math.PI * 1.05, Math.PI * 1.85); ctx.stroke();
      });

      // ── stand post ──
      var postTop = pivotY, postBot = pondY - pondRY * 0.2;
      var postG = ctx.createLinearGradient(cx - 6, 0, cx + 6, 0);
      postG.addColorStop(0, '#3a2410'); postG.addColorStop(0.5, '#6b4a1e'); postG.addColorStop(1, '#2a1a0a');
      ctx.fillStyle = postG;
      ctx.fillRect(cx - 5, postTop, 10, postBot - postTop);
      ctx.strokeStyle = 'rgba(212,175,55,0.5)'; ctx.lineWidth = 1.2;
      ctx.strokeRect(cx - 5, postTop, 10, postBot - postTop);

      // ── inflow spout (upper bamboo) ──
      var spoutX = cx - L * 0.3;
      ctx.fillStyle = '#2d4b1a';
      rr(4, 8, spoutX - 4, 13, 4); ctx.fill();
      ctx.strokeStyle = 'rgba(251,229,163,0.75)'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = '#1e3311'; ctx.fillRect(spoutX - 22, 8, 4, 13);
      // falling inflow stream
      var streamTop = 21, streamBot = pivotY - th / 2 - 2;
      var sg = ctx.createLinearGradient(0, streamTop, 0, streamBot);
      sg.addColorStop(0, 'rgba(160,250,255,0.85)'); sg.addColorStop(1, 'rgba(0,180,255,0.55)');
      ctx.strokeStyle = sg; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(spoutX, streamTop);
      for (var sy = streamTop; sy <= streamBot; sy += 6) {
        ctx.lineTo(spoutX + Math.sin(t * 9 + sy * 0.2) * 1.4, sy);
      }
      ctx.stroke();
      // moving sparkle segments
      for (var k = 0; k < 3; k++) {
        var yy = streamTop + ((t * 140 + k * 24) % Math.max(1, streamBot - streamTop));
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillRect(spoutX - 1, yy, 2, 5);
      }

      // ── tube (rotated) ──
      ctx.save();
      ctx.translate(cx, pivotY);
      ctx.rotate(angle);
      var tg = ctx.createLinearGradient(0, -th / 2, 0, th / 2);
      tg.addColorStop(0, '#7cb356'); tg.addColorStop(0.35, '#528637'); tg.addColorStop(0.75, '#355c21'); tg.addColorStop(1, '#1f3a12');
      rr(-L * 0.35, -th / 2, L, th, th * 0.42);
      ctx.fillStyle = tg; ctx.fill();
      ctx.strokeStyle = 'rgba(251,229,163,0.85)'; ctx.lineWidth = 1.6; ctx.stroke();
      // bamboo nodes
      [-0.02, 0.28].forEach(function (f) {
        ctx.fillStyle = 'rgba(18,38,9,0.85)'; ctx.fillRect(L * f - 3, -th / 2, 6, th);
        ctx.fillStyle = 'rgba(200,240,150,0.3)'; ctx.fillRect(L * f + 3, -th / 2, 2, th);
      });
      // water inside
      var fillW = (L - 5) * level;
      if (fillW > 1) {
        ctx.save();
        rr(-L * 0.35 + 2.5, -th / 2 + 3, fillW, th - 6, th * 0.32);
        ctx.clip();
        var wg = ctx.createLinearGradient(0, -th / 2, 0, th / 2);
        wg.addColorStop(0, 'rgba(170,252,255,0.82)'); wg.addColorStop(1, 'rgba(0,150,225,0.6)');
        ctx.fillStyle = wg; ctx.fillRect(-L * 0.35, -th / 2, L, th);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillRect(-L * 0.35 + fillW - 5 + Math.sin(t * 5) * 1.5, -th / 2 + 3, 3, th - 6);
        ctx.restore();
      }
      // pivot bolt
      ctx.fillStyle = '#ff2a8d'; ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(251,229,163,0.9)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();

      // ── pouring stream arc ──
      if (tipping && angle > 0.2) {
        var mouthX = cx + Math.cos(angle) * L * 0.65;
        var mouthY = pivotY + Math.sin(angle) * L * 0.65;
        var gg = ctx.createLinearGradient(mouthX, mouthY, pondX, pondY - 4);
        gg.addColorStop(0, 'rgba(170,252,255,0.85)'); gg.addColorStop(1, 'rgba(0,170,240,0.35)');
        ctx.strokeStyle = gg; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(mouthX, mouthY);
        ctx.quadraticCurveTo(mouthX + 14, mouthY + (pondY - mouthY) * 0.45, pondX, pondY - 5); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(mouthX + 1, mouthY + 2);
        ctx.quadraticCurveTo(mouthX + 14, mouthY + (pondY - mouthY) * 0.45, pondX, pondY - 5); ctx.stroke();
      }

      // ── droplets ──
      for (var di = 0; di < drops.length; di++) {
        var dr = drops[di];
        var da = clamp(dr.life / dr.max, 0, 1);
        ctx.fillStyle = 'rgba(150,245,255,' + (da * 0.85).toFixed(2) + ')';
        ctx.beginPath(); ctx.arc(dr.x, dr.y, dr.r, 0, Math.PI * 2); ctx.fill();
      }

      // ── fireflies ──
      for (var fi = 0; fi < flies.length; fi++) {
        var fl = flies[fi];
        var fx = fl.x * W + Math.sin(t * fl.s + fl.p) * 26;
        var fy = fl.y * H + Math.cos(t * fl.s * 0.8 + fl.p) * 14;
        var glow = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.9 * fl.s + fl.p));
        var fg = ctx.createRadialGradient(fx, fy, 0, fx, fy, fl.r * 5);
        fg.addColorStop(0, 'rgba(251,229,163,' + (glow * 0.9).toFixed(2) + ')');
        fg.addColorStop(0.4, 'rgba(255,120,190,' + (glow * 0.35).toFixed(2) + ')');
        fg.addColorStop(1, 'rgba(255,42,141,0)');
        ctx.fillStyle = fg;
        ctx.beginPath(); ctx.arc(fx, fy, fl.r * 5, 0, Math.PI * 2); ctx.fill();
      }

      // ── bottom vignette ──
      var vg = ctx.createLinearGradient(0, H - 46, 0, H);
      vg.addColorStop(0, 'rgba(13,1,4,0)'); vg.addColorStop(1, 'rgba(13,1,4,0.5)');
      ctx.fillStyle = vg; ctx.fillRect(0, H - 46, W, 46);
    }

    function frame(now) {
      requestAnimationFrame(frame);
      if (!visible) { last = now; return; }
      var dt = Math.min(0.04, (now - last) / 1000 || 0.016);
      last = now;
      update(dt);
      render();
    }

    function pour() {
      Sound.ensure();
      if (reduced) Sound.thock();
      level = 1;
      if (!tipping) startTip();
    }
    wrap.addEventListener('click', pour);
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pour(); }
    });

    render();
    requestAnimationFrame(frame);
  });

  /* ══════════════════════════════════════════════════════════════
     07 · GUESTBOOK — click-to-load (keeps initial page third-party-free)
     ══════════════════════════════════════════════════════════════ */
  safe('guestbook', function () {
    var btn = $('#gbLoad'), frame = $('#gbFrame');
    if (!btn || !frame) return;
    btn.addEventListener('click', function () {
      var src = frame.getAttribute('data-src');
      if (!src) return;
      frame.hidden = false;
      frame.src = src;
      btn.remove();
    });
  });

  /* ══════════════════════════════════════════════════════════════
     SPIDER EASTER EGG
     ══════════════════════════════════════════════════════════════ */
  safe('spider', function () {
    var sp = $('#spiderBtn');
    if (!sp) return;
    sp.addEventListener('click', function () {
      sp.classList.add('drop');
      var r = sp.getBoundingClientRect();
      FX.burst(r.left + r.width / 2, r.top + 52, 16, 5);
      Sound.sparkle();
      setTimeout(function () { sp.classList.remove('drop'); }, 900);
    });
  });

})();
