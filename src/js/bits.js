// bits.js: the code in the pictures.
//
// Pictures arrive as code. When one comes into view it shows as a block of
// symbols (ASCII like # $ ! @ %, with Greek and Arabic letters mixed in),
// which settles into the shape of the picture and then gives way to its
// real pixels. After that, moving the pointer over a picture brings the
// symbols back around it; they flicker, and fade away behind the pointer.
//
// The colours come from each picture: every symbol takes the colour the
// plate shows at its spot (the plate's five-colour map, in
// _includes/layout.html). Under the pointer the symbols are drawn bright on a
// darkened patch of the picture, so they carry its colours the way a
// coloured ASCII drawing would. A page's header can turn all of this off
// with  picture-code: no  (site.conf sets the default for every page).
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
  var STRENGTH = 0.95;  //   how strong they get, from 0 to 1
  var PATCH    = 0.92;  //   how dark the patch behind them gets, from 0 to 1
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

  // Under the pointer it's the other way round, as on a dark screen: bright
  // spots get heavy symbols and dark ones light symbols.
  var LENS = [SHADES[0], SHADES[1], "@#%&$8WMBΦΨΩΣΘشصضطظ"];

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
      job.shown = shown;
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
        // the plate's colour for this spot, pulled toward the darker end of
        // its map so it still reads on the paper
        cell.colour = css(job.shown(light[i] * 0.6));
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
        ctx.fillStyle = shaped && cell.colour ? cell.colour : job.ink;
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

  // How a plate shows each lightness of its picture, from 0 (black) to 1
  // (white): read from the five-colour filter its CSS points at (--map), and
  // worked out the way the filter does it, straight lines between the colours.
  function colours(frame) {
    var ref = getComputedStyle(frame).getPropertyValue("--map");
    var id = /#([\w-]+)/.exec(ref || "");
    var filter = id && document.getElementById(id[1]);
    var tables = filter ? ["R", "G", "B"].map(function (c) {
      var f = filter.querySelector("feFunc" + c);
      return f ? (f.getAttribute("tableValues") || "").trim().split(/[\s,]+/).map(Number) : [];
    }) : null;
    if (!tables || tables.some(function (t) { return t.length < 2 || t.some(isNaN); })) return twoColours(frame);
    return function (light) {
      var x = Math.min(1, Math.max(0, light));
      return tables.map(function (t) {
        var at = x * (t.length - 1), k = Math.min(t.length - 2, Math.floor(at));
        return t[k] + (at - k) * (t[k + 1] - t[k]);
      });
    };
  }

  // The same for the plain two-colour mix in css/site.css (.plate__frame),
  // in case the filter isn't there
  function twoColours(frame) {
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

  // A colour made bright and vivid enough to read on a dark patch, keeping
  // its hue: more of its colour, and a lightness between 0.64 and 0.82
  function vivid(c) {
    var r = c[0], g = c[1], b = c[2];
    var max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    var d = max - min, h = 0, s = 0;
    if (d > 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      if (h < 0) h += 6;
    }
    l = Math.min(0.82, Math.max(0.64, l));
    s = Math.min(1, s * 1.9 + 0.1);
    var C = (1 - Math.abs(2 * l - 1)) * s, X = C * (1 - Math.abs(h % 2 - 1)), m = l - C / 2;
    var out = h < 1 ? [C, X, 0] : h < 2 ? [X, C, 0] : h < 3 ? [0, C, X] : h < 4 ? [0, X, C] : h < 5 ? [X, 0, C] : [C, 0, X];
    return out.map(function (v) { return v + m; });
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
      p.spots = null;              // read again the next time the pointer comes over it
      p.canvas.hidden = true;
    }

    // Read the picture at four points a side per cell of the grid. A cell's
    // grey leans toward the darkest of its points, so thin lines still show.
    // Each cell keeps the colour the plate shows there, made vivid for its
    // symbol, and a kind of symbol by how bright the plate is there. The
    // patch behind the symbols is the plate's darkest colour.
    function read(p) {
      var img = p.frame.querySelector("img");
      if (!img || !img.complete || !img.naturalWidth || !p.cols || !p.rows) return false;
      var n = 4, W = p.cols * n, H = p.rows * n;
      try {
        var small = document.createElement("canvas");
        small.width = W;
        small.height = H;
        var s = small.getContext("2d", { willReadFrequently: true });
        s.imageSmoothingQuality = "high";
        s.drawImage(img, 0, 0, W, H);
        var data = s.getImageData(0, 0, W, H).data;
      } catch (err) { return false; }
      var shown = colours(p.frame);
      var lum = function (c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
      var black = shown(0), white = shown(1);
      p.patch = (lum(black) < lum(white) ? black : white).map(function (v) { return Math.round(v * 0.6 * 255); });
      p.spots = [];
      for (var r = 0; r < p.rows; r++) {
        for (var c = 0; c < p.cols; c++) {
          var sum = 0, least = 1;
          for (var y = 0; y < n; y++) {
            for (var x = 0; x < n; x++) {
              var i = ((r * n + y) * W + c * n + x) * 4;
              var v = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
              sum += v;
              if (v < least) least = v;
            }
          }
          var light = 0.4 * sum / (n * n) + 0.6 * least;
          var colour = shown(light), bright = lum(colour);
          p.spots.push({ set: LENS[bright > 0.62 ? 2 : bright > 0.32 ? 1 : 0], ink: css(vivid(colour)) });
        }
      }
      p.mask = document.createElement("canvas");      // the patch, one pixel per cell
      p.mask.width = p.cols;
      p.mask.height = p.rows;
      p.maskCtx = p.mask.getContext("2d");
      p.maskImg = p.maskCtx.createImageData(p.cols, p.rows);
      return true;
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
      if (!p.spots) read(p);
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
          if (!cell) p.lit.set(key, { ch: p.spots ? pick(p.spots[key].set) : symbol(), strength: strength, time: now });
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
    // they've gone. The dark patch goes down first: one pixel per cell on a
    // small canvas, stretched smoothly over the picture so its edge is soft.
    function draw() {
      var now = performance.now();
      var seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      running = false;
      pictures.forEach(function (p) {
        if (p.canvas.hidden) return;
        var ctx = p.ctx;
        ctx.clearRect(0, 0, p.canvas.width, p.canvas.height);
        var plain = getComputedStyle(p.frame).getPropertyValue("--code").trim() || "#000";
        var px = p.maskImg ? p.maskImg.data : null;
        if (px) px.fill(0);
        var marks = [];
        p.lit.forEach(function (cell, key) {
          var a = strengthNow(cell, now);
          if (a < 0.01) { p.lit.delete(key); return; }
          var spot = p.spots && p.spots[key];
          if (Math.random() < CHANGE * seconds) cell.ch = spot ? pick(spot.set) : symbol();
          if (px && spot) {
            var k = key * 4;
            px[k] = p.patch[0]; px[k + 1] = p.patch[1]; px[k + 2] = p.patch[2];
            px[k + 3] = Math.round(255 * PATCH * Math.min(1, a * 1.4));
          }
          marks.push([cell.ch, key, a, spot ? spot.ink : plain]);
        });
        if (px) {
          p.maskCtx.putImageData(p.maskImg, 0, 0);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(p.mask, 0, 0, p.cols * cellW, p.rows * cellH);
        }
        marks.forEach(function (m) {
          ctx.globalAlpha = Math.min(1, m[2] * 1.5) * STRENGTH;
          ctx.fillStyle = m[3];
          ctx.fillText(m[0], (m[1] % p.cols + 0.5) * cellW, (Math.floor(m[1] / p.cols) + 0.5) * cellH);
        });
        ctx.globalAlpha = 1;
        if (p.lit.size) running = true;
        else p.canvas.hidden = true;
      });
      if (running) requestAnimationFrame(draw);
    }

    window.addEventListener("resize", function () { pictures.forEach(fit); });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { pictures.forEach(fit); });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { pictures.forEach(fit); });
    }
    document.addEventListener("pointermove", move, { passive: true });
  }


  // ===== Start ================================================================
  arriveAsCode();
  if (canHover) codeUnderPointer();
})();
