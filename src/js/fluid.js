// fluid.js: the moving background.
//
// On a page whose header says  background: fluid  the page background flows
// slowly, like ink drifting through water, in the paper's own tones. It
// sits behind everything and doesn't follow the pointer. It's drawn with
// WebGL, the browser's built-in graphics, at a low resolution, which keeps
// it light on the computer. For anyone whose system asks for reduced motion
// it's drawn once and stays still. On a computer whose browser has no
// graphics chip to draw with, the background stays plain.
//
// The colours are --fluid-paper, --fluid-cool and --fluid-warm in
// css/site.css. site.conf sets the default for every page
// (background: plain).
//
// It's decoration only: it loads nothing, sends nothing, and the page works
// the same without it. Where WebGL isn't available the background is plain.

(function () {
  "use strict";

  // ----- Settings ----------------------------------------------------------
  var SPEED  = 1;     // how fast it flows; 0.5 is half as fast
  var SWIRLS = 1.4;   // how big the swirls are; smaller numbers make bigger swirls
  var SOFT   = 3;     // drawn at a third of the screen's sharpness: higher is lighter work
  var FPS    = 24;    // frames a second

  if (!/^fluid$/i.test((document.body.getAttribute("data-background") || "").trim())) return;
  var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var canvas = document.createElement("canvas");
  canvas.className = "page-fluid";
  canvas.setAttribute("aria-hidden", "true");
  // failIfMajorPerformanceCaveat: where the browser would have to draw it
  // without a graphics chip, which is slow, it gives up and the page stays plain.
  var gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false,
                                        powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
  if (!gl) return;

  // The picture is worked out for every point on the screen by this small
  // program, which runs on the graphics chip. It warps a cloudy pattern by
  // itself twice, which gives the curling, fluid look, and mixes the three
  // colours by it.
  var VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";
  var FRAGMENT = [
    "#ifdef GL_FRAGMENT_PRECISION_HIGH",
    "precision highp float;",
    "#else",
    "precision mediump float;",
    "#endif",
    "uniform vec2 size;",
    "uniform float time, swirls;",
    "uniform vec3 paper, cool, warm;",
    "float hash(vec2 p) {",
    "  p = fract(p * vec2(123.34, 456.21));",
    "  p += dot(p, p + 45.32);",
    "  return fract(p.x * p.y);",
    "}",
    "float noise(vec2 p) {",
    "  vec2 i = floor(p), f = fract(p);",
    "  vec2 u = f * f * (3.0 - 2.0 * f);",
    "  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),",
    "             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);",
    "}",
    "float cloud(vec2 p) {",
    "  float v = 0.0, a = 0.5;",
    "  for (int i = 0; i < 4; i++) {",
    "    v += a * noise(p);",
    "    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7;",
    "    a *= 0.5;",
    "  }",
    "  return v;",
    "}",
    "void main() {",
    "  vec2 uv = gl_FragCoord.xy / size.y * swirls;",
    "  float t = time;",
    "  vec2 q = vec2(cloud(uv + vec2(0.0, 0.06 * t)), cloud(uv + vec2(5.2, 1.3) - 0.05 * t));",
    "  vec2 r = vec2(cloud(uv + 3.0 * q + vec2(1.7, 9.2) + 0.04 * t),",
    "                cloud(uv + 3.0 * q + vec2(8.3, 2.8) - 0.03 * t));",
    "  float f = cloud(uv + 3.0 * r);",
    "  vec3 colour = mix(paper, cool, smoothstep(0.3, 0.75, f));",
    "  colour = mix(colour, warm, 0.9 * smoothstep(0.42, 0.85, r.x));",
    "  gl_FragColor = vec4(colour, 1.0);",
    "}"
  ].join("\n");

  function shader(type, source) {
    var s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }
  var vertex = shader(gl.VERTEX_SHADER, VERTEX), fragment = shader(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!vertex || !fragment) return;
  var program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);

  // One triangle big enough to cover the screen
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var where = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(where);
  gl.vertexAttribPointer(where, 2, gl.FLOAT, false, 0, 0);

  var u = {};
  ["size", "time", "swirls", "paper", "cool", "warm"].forEach(function (name) {
    u[name] = gl.getUniformLocation(program, name);
  });

  document.body.insertBefore(canvas, document.body.firstChild);

  // Any CSS colour as red, green and blue from 0 to 1
  var probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  function rgb(colour) {
    probe.fillStyle = "#000";
    probe.fillStyle = colour.trim() || "#000";
    probe.fillRect(0, 0, 1, 1);
    var d = probe.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255];
  }

  function colours() {
    var style = getComputedStyle(document.documentElement);
    gl.uniform3fv(u.paper, rgb(style.getPropertyValue("--fluid-paper")));
    gl.uniform3fv(u.cool, rgb(style.getPropertyValue("--fluid-cool")));
    gl.uniform3fv(u.warm, rgb(style.getPropertyValue("--fluid-warm")));
  }

  function fit() {
    canvas.width = Math.max(1, Math.ceil(window.innerWidth / SOFT));
    canvas.height = Math.max(1, Math.ceil(window.innerHeight / SOFT));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.size, canvas.width, canvas.height);
    gl.uniform1f(u.swirls, SWIRLS);
  }

  var begun = performance.now(), last = 0;
  function draw(at) {
    gl.uniform1f(u.time, at);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function frame() {
    var now = performance.now();
    if (now - last >= 1000 / FPS - 2) {
      last = now;
      draw(20 + (now - begun) / 1000 * SPEED);
    }
    requestAnimationFrame(frame);
  }

  colours();
  fit();
  if (still) draw(20);
  else requestAnimationFrame(frame);

  window.addEventListener("resize", function () { fit(); if (still) draw(20); });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () {
    colours();
    if (still) draw(20);
  });
  canvas.addEventListener("webglcontextlost", function () {   // the graphics chip was reset
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  });
})();
