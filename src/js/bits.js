// bits.js: the code in the pictures.
//
// Pictures arrive as code. When one comes into view it shows as a block of
// symbols (ASCII like # $ ! @ %, with Greek and Arabic letters mixed in),
// which settles into the shape of the picture and then gives way to its
// real pixels. After that, moving the pointer over a picture brings the
// symbols back around it; they flicker, and fade away behind the pointer.
//
// The colours come from each picture: its symbols are in its own ink colour
// on its own paper, so a green plate turns into green code. A page's header
// can turn all of this off with  picture-code: no  (site.conf sets the
// default for every page).
//
// It's decoration only: it loads nothing, sends nothing, and the pages work
// the same without it. It's off for anyone whose system asks for reduced
// motion, and the pointer part needs a mouse or trackpad.

(function () {
  "use strict";

  // ----- Settings ----------------------------------------------------------
  var SIZE     = 12;    // text size of the symbols, in pixels
  var ARRIVE   = 1.8;   // how long a picture takes to go from code to pixels, in seconds
  var RADIUS   = 110;   // under the pointer: how far around it the symbols show, in pixels
  var FADE     = 900;   //   how long they take to fade out, in milliseconds
  var STRENGTH = 0.9;   //   how strong they get, from 0 to 1
  var CHANGE   = 3;     // how many times a second a symbol changes; 0 keeps them still

  // The symbols. Six in ten come from the ASCII set, two from the Greek and
  // two from the Arabic (letters, then the digits 0 to 9).
  var ASCII  = "#$!@%&*+=?<>/\\|~^:;{}[]()0123456789ABCDEF";
  var GREEK  = "αβγδεζηθλμξπρσφψωΓΔΘΛΞΠΣΦΨΩ";
  var ARABIC = "ابتثجحخدذرزسشصضطظعغفقكلمنهوي٠١٢٣٤٥٦٧٨٩";

  // When a picture takes shape as code, its pale parts get light symbols
  // and its dark parts heavy ones.
  var SHADES = [
    ".·:-~,'",                            // pale
    "=+*<>/\\|;!?λνξτرزدو",              // middling
    "#$@%&8WMBΦΨΩΣΘشصضطظ"                // dark
  ];

  var calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var wanted = !/^(no|false|off)$/i.test(document.body.getAttribute("data-picture-code") || "");
  if (calm || !wanted) return;

  var mono = getComputedStyle(document.documentElement).getPropertyValue("--mono").trim() || "monospace";
  var cellW = Math.round(SIZE * 0.95);   // the grid the symbols sit on
  var cellH = Math.round(SIZE * 1.5);

  function pick(set) { return set.charAt(Math.floor(Math.random() * set.length)); }

  function symbol() {
    var r = Math.random();
    return pick(r < 0.6 ? ASCII : r < 0.8 ? GREEK : ARABIC);
  }

  // ===== Pictures arrive as code ==============================================
  function arriveAsCode() {
    var jobs = [];
    var running = false;
    var watcher = "IntersectionObserver" in window
      ? new IntersectionObserver(seen, { threshold: 0.2 }) : null;

    document.querySelectorAll(".plate__frame").forEach(function (frame) {
      var img = frame.querySelector("img");
      if (!img) return;
      var canvas = document.createElement("canvas");
      canvas.className = "plate__veil";
      canvas.setAttribute("aria-hidden", "true");
      frame.appendChild(canvas);
      frame.classList.add("plate__frame--code");    // css/site.css shows it now it's covered
      var job = { frame: frame, img: img, canvas: canvas, ctx: canvas.getContext("2d"),
                  inView: !watcher, loaded: false, start: 0, cells: [] };
      jobs.push(job);
      fit(job);
      if (img.complete && img.naturalWidth) sample(job);
      else {
        img.addEventListener("load", function () { sample(job); go(); });
        img.addEventListener("error", function () { finish(job); });
      }
      if (watcher) watcher.observe(frame);
    });
    go();

    function seen(entries) {
      entries.forEach(function (entry) {
        jobs.forEach(function (job) {
          if (job.frame === entry.target && entry.isIntersecting) {
            job.inView = true;
            watcher.unobserve(job.frame);
          }
        });
      });
      go();
    }

    // Size the canvas and its grid to the picture, work out its colours, and
    // cover the picture with a still block of code until it's ready to go
    function fit(job) {
      var ratio = window.devicePixelRatio || 1;
      var w = job.frame.clientWidth, h = job.frame.clientHeight;
      job.w = w; job.h = h;
      job.canvas.width = Math.max(1, Math.round(w * ratio));
      job.canvas.height = Math.max(1, Math.round(h * ratio));
      job.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      job.ctx.font = "400 " + SIZE + "px " + mono;
      job.ctx.textAlign = "center";
      job.ctx.textBaseline = "middle";
      job.cols = Math.max(1, Math.floor(w / cellW));
      job.rows = Math.max(1, Math.floor(h / cellH));
      var shown = colours(job.frame);
      job.paper = css(shown(0.96));
      job.ink = css(shown(0));
      job.cells = [];
      for (var r = 0; r < job.rows; r++) {
        for (var c = 0; c < job.cols; c++) {
          job.cells.push({
            x: c * cellW, y: r * cellH,                   // the last row and column reach the edges
            w: c === job.cols - 1 ? w - c * cellW : cellW,
            h: r === job.rows - 1 ? h - r * cellH : cellH,
            noise: symbol(), shape: "", strength: 0,
            settle: 0.15 + 0.45 * Math.random(),          // when it takes the picture's shape
            reveal: 0.75 + 0.85 * (0.6 * r / job.rows + 0.4 * Math.random())   // when it gives way
          });
        }
      }
      if (job.loaded) sample(job);
      paint(job, 0, true);
    }

    // Read the picture, small, to choose each cell's symbol: heavy where it's dark
    function sample(job) {
      job.loaded = true;
      if (!job.cells.length) return;
      var small = document.createElement("canvas");
      small.width = job.cols;
      small.height = job.rows;
      var s = small.getContext("2d", { willReadFrequently: true });
      s.imageSmoothingQuality = "high";
      s.drawImage(job.img, 0, 0, job.cols, job.rows);
      var data = s.getImageData(0, 0, job.cols, job.rows).data;
      var light = [];
      for (var i = 0; i < job.cells.length; i++) {
        light.push((0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255);
      }
      var sorted = light.slice().sort(function (a, b) { return a - b; });
      var paper = sorted[Math.floor(sorted.length * 0.85)], darkest = sorted[Math.floor(sorted.length * 0.03)];
      var span = Math.max(0.05, paper - darkest);
      job.cells.forEach(function (cell, i) {
        var ink = Math.min(1, Math.max(0, (paper - light[i]) / span));
        cell.shape = ink < 0.12 ? "" : pick(SHADES[ink < 0.35 ? 0 : ink < 0.6 ? 1 : 2]);
        cell.strength = 0.35 + 0.65 * ink;
      });
    }

    // Start every picture that's in view and loaded, and keep drawing
    function go() {
      var now = performance.now();
      jobs.forEach(function (job) {
        if (!job.start && job.inView && job.loaded && !job.done) job.start = now;
      });
      if (!running && jobs.some(function (job) { return job.inView && !job.done; })) {
        running = true;
        requestAnimationFrame(frame);
      }
    }

    function frame() {
      var now = performance.now();
      running = false;
      jobs.forEach(function (job) {
        if (job.done || !job.inView) return;
        var t = job.start ? (now - job.start) / 1000 * (1.8 / ARRIVE) : 0;
        if (job.start && t > 1.8) { finish(job); return; }
        paint(job, t, !job.start);
        running = true;
      });
      if (running) requestAnimationFrame(frame);
    }

    // Draw the code at time t (in seconds of a 1.8 second arrival). While a
    // picture waits to load, its code just flickers.
    function paint(job, t, waiting) {
      var ctx = job.ctx;
      ctx.clearRect(0, 0, job.w, job.h);
      job.cells.forEach(function (cell) {
        var veil = waiting || t < cell.reveal ? 1 : 1 - (t - cell.reveal) / 0.2;
        if (veil <= 0) return;
        ctx.globalAlpha = veil;
        ctx.fillStyle = job.paper;
        ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
        var shaped = !waiting && t >= cell.settle;
        if (!shaped && Math.random() < 0.08) cell.noise = symbol();
        var ch = shaped ? cell.shape : cell.noise;
        if (!ch) return;
        ctx.globalAlpha = veil * (shaped ? cell.strength : 0.5);
        ctx.fillStyle = job.ink;
        ctx.fillText(ch, cell.x + cellW / 2, cell.y + cellH / 2, cellW);
      });
      ctx.globalAlpha = 1;
    }

    function finish(job) {
      job.done = true;
      if (job.canvas.parentNode) job.canvas.parentNode.removeChild(job.canvas);
    }

    window.addEventListener("resize", function () {
      jobs.forEach(function (job) {
        if (job.done) return;
        if (job.start) finish(job); else fit(job);
      });
    });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
      jobs.forEach(function (job) { if (!job.done && !job.start) fit(job); });
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        jobs.forEach(function (job) { if (!job.done && !job.start) paint(job, 0, true); });
      });
    }
  }

  // How a plate shows each lightness of its picture, from 0 (ink) to 1
  // (paper), worked out the same way css/site.css mixes it (.plate__frame).
  function colours(frame) {
    var style = getComputedStyle(frame);
    var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var line = rgb(style.getPropertyValue(dark ? "--line-d" : "--line-l"));
    var ground = rgb(style.getPropertyValue(dark ? "--ground-d" : "--ground-l"));
    return function (light) {
      return [0, 1, 2].map(function (i) {
        return dark ? line[i] * (1 - (1 - ground[i]) * light)
                    : ground[i] * (1 - (1 - line[i]) * (1 - light));
      });
    };
  }

  // Any CSS colour as red, green and blue from 0 to 1
  var probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function rgb(colour) {
    probe.fillStyle = "#000";
    probe.fillStyle = colour.trim() || "#000";
    probe.fillRect(0, 0, 1, 1);
    var d = probe.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255];
  }

  function css(c) {
    return "rgb(" + c.map(function (v) { return Math.round(v * 255); }).join(",") + ")";
  }


  // ===== Code under the pointer ===============================================
  function codeUnderPointer() {
    var pictures = new Map();   // picture frame -> its canvas and lit symbols
    var running = false, last = 0;

    function fit(p) {
      var ratio = window.devicePixelRatio || 1;
      var w = p.frame.clientWidth, h = p.frame.clientHeight;
      p.canvas.width = Math.round(w * ratio);
      p.canvas.height = Math.round(h * ratio);
      p.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      p.ctx.font = "400 " + SIZE + "px " + mono;
      p.ctx.textAlign = "center";
      p.ctx.textBaseline = "middle";
      p.cols = Math.floor(w / cellW);
      p.rows = Math.floor(h / cellH);
      p.lit.clear();
      p.canvas.hidden = true;
    }

    // The canvas for a picture, made the first time the pointer comes over it
    function pictureFor(frame) {
      var p = pictures.get(frame);
      if (!p) {
        var canvas = document.createElement("canvas");
        canvas.className = "plate__code";
        canvas.setAttribute("aria-hidden", "true");
        frame.appendChild(canvas);
        p = { frame: frame, canvas: canvas, ctx: canvas.getContext("2d"), cols: 0, rows: 0, lit: new Map() };
        fit(p);
        pictures.set(frame, p);
      }
      return p;
    }

    function strengthNow(cell, now) {
      return cell.strength * Math.min(1, Math.max(0, 1 - (now - cell.time) / FADE));
    }

    // Light up the symbols around the pointer, if it's over a picture
    function move(e) {
      if (e.pointerType === "touch" || !e.target.closest) return;
      var frame = e.target.closest(".plate__frame");
      if (!frame) return;
      var p = pictureFor(frame);
      var box = frame.getBoundingClientRect();
      var x = e.clientX - box.left, y = e.clientY - box.top, now = performance.now();
      var c0 = Math.max(0, Math.floor((x - RADIUS) / cellW));
      var c1 = Math.min(p.cols - 1, Math.floor((x + RADIUS) / cellW));
      var r0 = Math.max(0, Math.floor((y - RADIUS) / cellH));
      var r1 = Math.min(p.rows - 1, Math.floor((y + RADIUS) / cellH));
      for (var r = r0; r <= r1; r++) {
        for (var c = c0; c <= c1; c++) {
          var dx = (c + 0.5) * cellW - x, dy = (r + 0.5) * cellH - y;
          var near = 1 - Math.sqrt(dx * dx + dy * dy) / RADIUS;
          if (near <= 0) continue;
          var strength = near * near * (3 - 2 * near);       // soft edge
          var key = r * p.cols + c;
          var cell = p.lit.get(key);
          if (!cell) p.lit.set(key, { ch: symbol(), strength: strength, time: now });
          else if (strengthNow(cell, now) < strength) { cell.strength = strength; cell.time = now; }
        }
      }
      p.canvas.hidden = false;
      if (!running) {
        running = true;
        last = now;
        requestAnimationFrame(draw);
      }
    }

    // Draw every lit symbol, changing a few and fading them all; stop once
    // they've gone
    function draw() {
      var now = performance.now();
      var seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      running = false;
      pictures.forEach(function (p) {
        if (p.canvas.hidden) return;
        var ctx = p.ctx;
        ctx.clearRect(0, 0, p.canvas.width, p.canvas.height);
        ctx.fillStyle = getComputedStyle(p.frame).getPropertyValue("--code").trim() || "#000";
        p.lit.forEach(function (cell, key) {
          var a = strengthNow(cell, now);
          if (a < 0.01) { p.lit.delete(key); return; }
          if (Math.random() < CHANGE * seconds) cell.ch = symbol();
          ctx.globalAlpha = a * STRENGTH;
          ctx.fillText(cell.ch, (key % p.cols + 0.5) * cellW, (Math.floor(key / p.cols) + 0.5) * cellH);
        });
        ctx.globalAlpha = 1;
        if (p.lit.size) running = true;
        else p.canvas.hidden = true;
      });
      if (running) requestAnimationFrame(draw);
    }

    window.addEventListener("resize", function () { pictures.forEach(fit); });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { pictures.forEach(fit); });
    }
    document.addEventListener("pointermove", move, { passive: true });
  }


  // ===== Start ================================================================
  arriveAsCode();
  if (canHover) codeUnderPointer();
})();
