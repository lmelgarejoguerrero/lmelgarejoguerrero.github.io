/* Lucas Melgarejo · lucasmelgarejo.me
   Orbe de plasma volumétrico (WebGL2) con levitación, partículas y
   fractura en fragmentos luminosos al scrollear.
   Sin dependencias. Pensado para scroll fluido:
   - Métricas de layout cacheadas (nada de getBoundingClientRect por frame).
   - El shader del orbe se renderiza a resolución acotada y a ~30 fps;
     las partículas siguen a 60 fps con sprites pre-renderizados.
   - DPR adaptativo: si el frame rate cae, baja la resolución del canvas.
   - El progreso sale del track sticky y se revierte al subir.
   - Reduced-motion deja el orbe luminoso estático.
*/
(function () {
  "use strict";

  var canvas = document.getElementById("hero-canvas");
  var stage = canvas && canvas.parentElement;
  var hero = document.getElementById("inicio");
  var orb = document.getElementById("hero-orb");
  if (!canvas || !stage || !hero || !canvas.getContext) return;

  var ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  var reduceMotion = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  var TAU = Math.PI * 2;
  var MAX_DPR = 1.5; // densidad máxima del canvas principal
  var GL_EVERY = 32; // ms entre renders del plasma (~30 fps)

  /* ---------- WebGL (solo el plasma del orbe) ---------- */
  var glCanvas = document.createElement("canvas");
  var gl = glCanvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false
  });
  var orbCanvas = document.createElement("canvas");
  var orbCtx = orbCanvas.getContext("2d", { alpha: true });
  var program = null;
  var uniforms = null;
  var useGl = Boolean(gl);
  var glReady = false;
  var glStamp = -1e9;

  var VERT = "#version 300 es\n" +
    "const vec2 verts[3] = vec2[3](vec2(-1.0,-1.0), vec2(3.0,-1.0), vec2(-1.0,3.0));\n" +
    "out vec2 v_uv;\n" +
    "void main(){\n" +
    "  vec2 p = verts[gl_VertexID];\n" +
    "  v_uv = p * 0.5 + 0.5;\n" +
    "  gl_Position = vec4(p, 0.0, 1.0);\n" +
    "}\n";

  /* fbm de 3 octavas + fbm2 de 2: mismo aire que el shader original,
     bastante más barato por píxel. */
  var FRAG = "#version 300 es\n" +
    "precision highp float;\n" +
    "in vec2 v_uv;\n" +
    "out vec4 outColor;\n" +
    "uniform vec2 u_res;\n" +
    "uniform float u_time;\n" +
    "uniform float u_energy;\n" +
    "uniform float u_light;\n" +
    "uniform float u_alpha;\n" +
    "uniform float u_radius;\n" +
    "float hash(vec3 p){\n" +
    "  p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));\n" +
    "  p *= 17.0;\n" +
    "  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));\n" +
    "}\n" +
    "float noise(vec3 x){\n" +
    "  vec3 i = floor(x);\n" +
    "  vec3 f = fract(x);\n" +
    "  f = f * f * (3.0 - 2.0 * f);\n" +
    "  return mix(\n" +
    "    mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),\n" +
    "    mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),\n" +
    "    f.z);\n" +
    "}\n" +
    "float fbm(vec3 p){\n" +
    "  float v = 0.0;\n" +
    "  float a = 0.56;\n" +
    "  for(int i = 0; i < 3; i++){\n" +
    "    v += a * noise(p);\n" +
    "    p = p * 2.03 + vec3(1.7, 9.2, 3.1);\n" +
    "    a *= 0.5;\n" +
    "  }\n" +
    "  return v;\n" +
    "}\n" +
    "float fbm2(vec3 p){\n" +
    "  return 0.62 * noise(p) + 0.38 * noise(p * 2.03 + vec3(1.7, 9.2, 3.1));\n" +
    "}\n" +
    "void main(){\n" +
    "  vec2 uv = (v_uv - 0.5) * u_res;\n" +
    "  vec2 sp = uv / u_radius;\n" +
    "  float r = length(sp);\n" +
    "  float t = u_time * (0.15 + u_energy * 0.07);\n" +
    "  float inside = min(r, 0.999);\n" +
    "  float z = sqrt(max(0.0, 1.0 - inside * inside));\n" +
    "  vec3 n = normalize(vec3(sp, z + 0.0001));\n" +
    "  float lon = atan(n.x, max(n.z, 0.08));\n" +
    "  float lat = n.y;\n" +
    "  vec3 q = vec3(lon * 0.95 + t * 0.18, lat * 1.35, n.z * 0.72 + t * 0.05);\n" +
    "  float wx = fbm(q + vec3(0.0, t * 0.12, 0.4));\n" +
    "  float wy = fbm(q + vec3(3.7, 1.4, -t * 0.1));\n" +
    "  float wz = 0.5 + 0.5 * sin(q.x * 2.1 + wx * 3.1 + q.y * 1.7 - t * 0.25);\n" +
    "  vec3 warp = vec3(wx, wy, wz);\n" +
    "  float silk = fbm(q + warp * 1.25);\n" +
    "  float silk2 = fbm2(q * 1.28 + warp.yzx * 1.05 - vec3(t * 0.04));\n" +
    "  float current = smoothstep(0.32, 0.66, silk);\n" +
    "  float current2 = smoothstep(0.34, 0.68, silk2);\n" +
    "  float wrap = 0.5 + 0.5 * sin(lat * 4.6 + warp.x * 2.3 + lon * 1.45 + t * 0.7);\n" +
    "  wrap = smoothstep(0.16, 0.86, wrap);\n" +
    "  float warm = smoothstep(-0.08, 0.62, n.x * 0.95 + (warp.y - 0.5) * 0.4);\n" +
    "  float cool = 1.0 - warm * 0.82;\n" +
    "  vec3 dark = mix(vec3(0.008, 0.012, 0.024), vec3(0.05, 0.08, 0.17), u_light);\n" +
    "  vec3 slate = mix(vec3(0.03, 0.045, 0.08), vec3(0.15, 0.23, 0.45), u_light);\n" +
    "  vec3 ice = mix(vec3(0.34, 0.62, 1.0), vec3(0.17, 0.43, 0.98), u_light);\n" +
    "  vec3 mist = mix(vec3(0.86, 0.93, 1.0), vec3(1.0, 0.985, 0.95), u_light);\n" +
    "  vec3 amber = mix(vec3(1.0, 0.44, 0.12), vec3(0.96, 0.36, 0.08), u_light);\n" +
    "  vec3 ember = mix(vec3(1.0, 0.62, 0.26), vec3(1.0, 0.55, 0.22), u_light);\n" +
    "  float depth = smoothstep(0.05, 0.95, z);\n" +
    "  vec3 col = mix(dark, slate, 0.12 + depth * 0.18);\n" +
    "  col = mix(col, ice, clamp(current * cool * wrap * 1.15, 0.0, 1.0));\n" +
    "  col = mix(col, mist, current * cool * 0.34);\n" +
    "  col = mix(col, amber, clamp(current2 * warm * wrap * 1.2, 0.0, 1.0));\n" +
    "  col = mix(col, ember, pow(current2, 1.35) * warm * 0.52);\n" +
    "  float fres = pow(1.0 - z, 2.05);\n" +
    "  col += ice * fres * (0.3 + cool * 0.36);\n" +
    "  col += amber * fres * warm * 0.62;\n" +
    "  float crown = exp(-dot(n.xy - vec2(-0.14, 0.6), n.xy - vec2(-0.14, 0.6)) * 6.4);\n" +
    "  float lower = exp(-dot(n.xy - vec2(-0.46, -0.44), n.xy - vec2(-0.46, -0.44)) * 6.8);\n" +
    "  col += mist * (crown * 0.7 + lower * 0.52) * mix(1.0, 0.66, u_light);\n" +
    "  col += vec3(1.0) * (crown * 0.32 + lower * 0.22) * (1.0 - u_light * 0.55);\n" +
    "  float seam = smoothstep(0.455, 0.5, abs(silk - 0.52)) * smoothstep(0.575, 0.5, abs(silk - 0.52));\n" +
    "  col += mix(mist, amber, warm) * seam * u_energy * 0.7;\n" +
    "  col *= 1.0 + u_energy * 0.28;\n" +
    "  float sphere = smoothstep(1.16, 0.7, r);\n" +
    "  float halo = exp(-r * 1.8) * 0.64;\n" +
    "  halo *= smoothstep(2.55, 1.48, r);\n" +
    "  float rim = exp(-pow((r - 0.9) * 4.6, 2.0));\n" +
    "  float tendril = smoothstep(0.46, 0.8, fbm2(vec3(sp * 1.65, t * 0.55))) * smoothstep(1.5, 0.9, r) * smoothstep(0.74, 1.04, r);\n" +
    "  tendril *= smoothstep(-0.02, 0.78, sp.x);\n" +
    "  vec2 flareUv = vec2(uv.x * 0.94 + uv.y * 0.34, uv.y * 0.94 - uv.x * 0.34);\n" +
    "  float flare = exp(-abs(flareUv.y) / (u_radius * 0.042)) * exp(-abs(flareUv.x) / (u_radius * 2.05));\n" +
    "  flare *= mix(1.0, 0.62, u_light);\n" +
    "  flare *= smoothstep(3.45, 1.92, abs(flareUv.x) / u_radius);\n" +
    "  vec3 flareIce = mix(ice, vec3(0.78, 0.88, 1.0), u_light);\n" +
    "  vec3 flareAmber = mix(amber, vec3(1.0, 0.74, 0.46), u_light);\n" +
    "  vec3 flareCol = mix(flareIce, flareAmber, smoothstep(-0.45, 0.72, flareUv.x / u_radius));\n" +
    "  flareCol = mix(flareCol, vec3(1.0), exp(-abs(flareUv.x) / (u_radius * 0.32)) * mix(0.7, 0.9, u_light));\n" +
    "  float haloA = mix(0.52, 0.32, u_light);\n" +
    "  float alpha = sphere * mix(0.96, 0.93, u_light) + halo * haloA + rim * 0.24 + tendril * 0.58 + flare * mix(0.34, 0.26, u_light);\n" +
    "  vec3 rgb = col * sphere + ice * halo * mix(0.34, 0.3, u_light) + mist * rim * cool * 0.22 + amber * tendril * 1.0 + flareCol * flare;\n" +
    "  rgb += ice * rim * cool * 0.22;\n" +
    "  float canvasR = length((v_uv - 0.5) * 2.0);\n" +
    "  float edgeFade = smoothstep(0.98, 0.58, canvasR);\n" +
    "  alpha = clamp(alpha, 0.0, 1.0) * u_alpha * edgeFade;\n" +
    "  rgb *= edgeFade;\n" +
    "  outColor = vec4(rgb * alpha, alpha);\n" +
    "}\n";

  /* ---------- Estado ---------- */
  var ambient = [];
  var sparks = [];
  var shards = [];
  var textRects = [];
  var sprites = null;
  var width = 0;
  var height = 0;
  var dpr = 1;
  var baseDpr = 1;
  var dprCap = MAX_DPR;
  var isNarrow = false;
  var restCx = 0;
  var restCy = 0;
  var orbR = 0;
  var orbPad = 0;
  var orbCss = 0;
  var orbPx = 0;
  var orbScale = 1;
  var heroTop = 0;
  var track = 0;
  var raf = 0;
  var running = false;
  var visible = true;
  var last = 0;
  var elapsed = 0;
  var light = false;
  var targetProgress = 0;
  var progress = 0;
  var lastCssP = -1;
  var frameAvg = 0.016;
  var lastQualityDrop = -10;

  /* ---------- Utilidades ---------- */
  function isLightTheme() {
    return document.documentElement.getAttribute("data-theme") === "light";
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rgba(rgb, a) {
    return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a + ")";
  }

  /* ---------- Paleta (oscuro / papel cálido) ---------- */
  function palette() {
    if (light) {
      return {
        ice: [30, 84, 206],
        iceSoft: [84, 122, 198],
        white: [255, 251, 243],
        ember: [204, 76, 20],
        emberSoft: [222, 120, 48]
      };
    }
    return {
      ice: [126, 178, 255],
      iceSoft: [86, 132, 230],
      white: [255, 255, 255],
      ember: [255, 132, 58],
      emberSoft: [255, 176, 96]
    };
  }

  /* ---------- Sprites (se dibujan con drawImage, sin paths por frame) ---------- */
  function makeSprite(w, h) {
    var c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  function makeDot(col) {
    var c = makeSprite(48, 48);
    var g = c.getContext("2d");
    var grd = g.createRadialGradient(24, 24, 0, 24, 24, 24);
    grd.addColorStop(0, rgba(col, 1));
    grd.addColorStop(0.3, rgba(col, 0.97));
    grd.addColorStop(0.52, rgba(col, 0.22));
    grd.addColorStop(1, rgba(col, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, 48, 48);
    return c;
  }

  function makeGlow(col) {
    var c = makeSprite(64, 64);
    var g = c.getContext("2d");
    var grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, rgba(col, 0.6));
    grd.addColorStop(0.35, rgba(col, 0.22));
    grd.addColorStop(0.7, rgba(col, 0.06));
    grd.addColorStop(1, rgba(col, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return c;
  }

  function makeStreak(col) {
    var c = makeSprite(64, 12);
    var g = c.getContext("2d");
    var grd = g.createLinearGradient(0, 0, 64, 0);
    grd.addColorStop(0, rgba(col, 0.95));
    grd.addColorStop(0.3, rgba(col, 0.42));
    grd.addColorStop(1, rgba(col, 0));
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 12);
    return c;
  }

  /* Esquirla de vidrio/plasma: polígono irregular con faceta y borde iluminado */
  function makeShardSprite(col, hi, seed, squish) {
    var S = 96;
    var c = makeSprite(S, S);
    var g = c.getContext("2d");
    var rng = mulberry32(seed);
    var cx = S / 2;
    var cy = S / 2;
    var n = 4 + Math.floor(rng() * 3);
    var rot = rng() * TAU;
    var step = TAU / n;
    var pts = [];
    var i;
    for (i = 0; i < n; i++) {
      var a = rot + i * step + (rng() - 0.5) * step * 0.6;
      var rr = 22 + rng() * 15;
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * squish]);
    }
    // halo suave
    var glow = g.createRadialGradient(cx, cy, 4, cx, cy, 47);
    glow.addColorStop(0, rgba(col, light ? 0.2 : 0.34));
    glow.addColorStop(0.55, rgba(col, light ? 0.05 : 0.09));
    glow.addColorStop(1, rgba(col, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, S, S);
    // cuerpo
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (i = 1; i < n; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    var body = g.createLinearGradient(cx - 26, cy - 26, cx + 26, cy + 26);
    body.addColorStop(0, rgba(hi, 0.98));
    body.addColorStop(0.42, rgba(col, 0.94));
    body.addColorStop(1, rgba(col, 0.5));
    g.fillStyle = body;
    g.fill();
    // faceta interior
    var p0 = pts[0];
    var p1 = pts[1];
    g.beginPath();
    g.moveTo(p0[0], p0[1]);
    g.lineTo(p1[0], p1[1]);
    g.lineTo(cx + (rng() - 0.5) * 8, cy + (rng() - 0.5) * 8);
    g.closePath();
    g.fillStyle = rgba(hi, 0.3);
    g.fill();
    // borde con luz
    var rim = g.createLinearGradient(cx - 30, cy - 30, cx + 30, cy + 30);
    rim.addColorStop(0, rgba(hi, 0.9));
    rim.addColorStop(0.5, rgba(col, 0.42));
    rim.addColorStop(1, rgba(col, 0.18));
    g.lineWidth = 1.5;
    g.lineJoin = "round";
    g.strokeStyle = rim;
    g.stroke();
    return c;
  }

  function buildSprites() {
    var pal = palette();
    var kinds = ["ice", "iceSoft", "white", "ember", "emberSoft"];
    var out = { shards: [] };
    var i;
    for (i = 0; i < kinds.length; i++) {
      var k = kinds[i];
      var col = pal[k];
      out[k] = { dot: makeDot(col), glow: makeGlow(col), streak: makeStreak(col) };
    }
    // 0-3 hielo, 4-7 brasa, 8-11 luz blanca
    var defs = [
      [pal.ice, pal.white, 0.62],
      [pal.ember, pal.emberSoft, 0.58],
      [pal.iceSoft, pal.white, 0.7]
    ];
    for (var d = 0; d < defs.length; d++) {
      for (var v = 0; v < 4; v++) {
        out.shards.push(
          makeShardSprite(defs[d][0], defs[d][1], 500 + d * 101 + v * 17, defs[d][2] * (0.82 + v * 0.12))
        );
      }
    }
    sprites = out;
  }

  /* ---------- WebGL: init / render ---------- */
  function compile(type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function initGl() {
    if (!gl) return false;
    var vs = compile(gl.VERTEX_SHADER, VERT);
    var fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    uniforms = {
      res: gl.getUniformLocation(program, "u_res"),
      time: gl.getUniformLocation(program, "u_time"),
      energy: gl.getUniformLocation(program, "u_energy"),
      light: gl.getUniformLocation(program, "u_light"),
      alpha: gl.getUniformLocation(program, "u_alpha"),
      radius: gl.getUniformLocation(program, "u_radius")
    };
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    return true;
  }

  if (glCanvas.addEventListener) {
    glCanvas.addEventListener("webglcontextlost", function (event) {
      event.preventDefault();
      useGl = false;
      glReady = false;
    });
    glCanvas.addEventListener("webglcontextrestored", function () {
      if (initGl()) {
        useGl = true;
        glReady = false;
        glStamp = -1e9;
      }
    });
  }

  function renderOrbGl(t, energy, alpha) {
    gl.viewport(0, 0, orbPx, orbPx);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniform2f(uniforms.res, orbCss, orbCss);
    gl.uniform1f(uniforms.time, reduceMotion ? 0.4 : t);
    gl.uniform1f(uniforms.energy, energy);
    gl.uniform1f(uniforms.light, light ? 1 : 0);
    gl.uniform1f(uniforms.alpha, alpha);
    gl.uniform1f(uniforms.radius, orbR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* Respaldo 2D si no hay WebGL2 (se ve parecido, no idéntico) */
  function renderOrbFallback(t, energy, alpha) {
    if (!orbCtx) return;
    var size = orbCss;
    var cx = size / 2;
    var cy = size / 2;
    var r = orbR;
    var pal = palette();
    orbCtx.setTransform(orbScale, 0, 0, orbScale, 0, 0);
    orbCtx.globalCompositeOperation = "source-over";
    orbCtx.globalAlpha = 1;
    orbCtx.clearRect(0, 0, size, size);
    orbCtx.globalAlpha = alpha;
    var bloom = orbCtx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 2.15);
    bloom.addColorStop(0, rgba(pal.ice, light ? 0.2 : 0.28));
    bloom.addColorStop(0.62, rgba(pal.ice, light ? 0.07 : 0.1));
    bloom.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = bloom;
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r * 2.15, 0, TAU);
    orbCtx.fill();
    var core = orbCtx.createRadialGradient(cx - r * 0.22, cy - r * 0.28, r * 0.08, cx, cy, r * 1.02);
    if (light) {
      core.addColorStop(0, "rgba(170,198,246,0.6)");
      core.addColorStop(0.5, "rgba(30,48,92,0.66)");
      core.addColorStop(1, "rgba(12,20,42,0)");
    } else {
      core.addColorStop(0, "rgba(28,40,68,0.42)");
      core.addColorStop(0.55, "rgba(8,10,18,0.7)");
      core.addColorStop(1, "rgba(2,3,6,0)");
    }
    orbCtx.fillStyle = core;
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r * 1.08, 0, TAU);
    orbCtx.fill();
    orbCtx.globalCompositeOperation = "lighter";
    orbCtx.filter = "blur(12px)";
    for (var i = 0; i < 7; i++) {
      var a = t * (0.25 + i * 0.04) + i;
      var x = cx + Math.cos(a) * r * 0.28;
      var y = cy + Math.sin(a * 0.8) * r * 0.22;
      var g = orbCtx.createRadialGradient(x, y, r * 0.04, x, y, r * 0.55);
      var col = i % 2 ? pal.emberSoft : pal.ice;
      g.addColorStop(0, rgba(col, 0.28 + energy * 0.1));
      g.addColorStop(1, "rgba(0,0,0,0)");
      orbCtx.fillStyle = g;
      orbCtx.beginPath();
      orbCtx.arc(x, y, r * 0.55, 0, TAU);
      orbCtx.fill();
    }
    orbCtx.filter = "none";
    orbCtx.globalCompositeOperation = "source-over";
    orbCtx.globalAlpha = 1;
  }

  /* ---------- Partículas ---------- */
  function ambientCount() {
    return isNarrow ? 72 : 112;
  }

  function sparkCount() {
    return isNarrow ? 230 : 320;
  }

  function shardCount() {
    return isNarrow ? 62 : 86;
  }

  function makeAmbient() {
    var depth = Math.random();
    var kindRoll = Math.random();
    return {
      angle: Math.random() * TAU,
      radius: rand(1.08, 1.95),
      orbit: rand(0.12, 0.42) * (Math.random() > 0.5 ? 1 : -1),
      bob: rand(0.4, 1.2),
      phase: Math.random() * TAU,
      size: lerp(0.65, 2.4, 1 - depth) * rand(0.85, 1.15),
      depth: depth,
      kind: kindRoll > 0.72 ? "ember" : kindRoll > 0.38 ? "ice" : "white",
      twinkle: Math.random() * TAU,
      twinkleSpeed: rand(1.1, 2.6),
      glow: Math.random() > 0.62
    };
  }

  function makeSpark(index, total) {
    var angle = (index / total) * TAU + rand(-0.2, 0.2);
    var kindRoll = Math.random();
    return {
      angle: angle,
      originR: rand(0.74, 1.0),
      delay: rand(0, 0.18),
      speed: rand(0.5, 1.9),
      drag: rand(0.7, 1.16),
      spin: rand(-1.5, 1.5),
      lift: rand(-0.2, 0.26),
      size: rand(0.55, 1.9),
      kind: kindRoll > 0.7 ? "ember" : kindRoll > 0.34 ? "ice" : "white",
      twinkle: Math.random() * TAU,
      twinkleSpeed: rand(1.4, 3.2),
      trail: rand(0.4, 1)
    };
  }

  function rebuildParticles() {
    var i;
    ambient = [];
    sparks = [];
    for (i = 0; i < ambientCount(); i++) ambient.push(makeAmbient());
    for (i = 0; i < sparkCount(); i++) sparks.push(makeSpark(i, sparkCount()));
  }

  /* Esquirlas: cada una nace en un punto del borde del orbe, se desprende
     en un momento propio de la fractura (birth) y sale despedida con
     arrastre, giro y una leve turbulencia. Todo es función de `shatter`,
     así que se revierte al subir el scroll. */
  function buildShards() {
    var rng = mulberry32(isNarrow ? 20261226 : 20261227);
    var count = shardCount();
    shards = [];
    for (var i = 0; i < count; i++) {
      var ang = rng() * TAU;
      var big = Math.pow(rng(), 2.4);
      var kindRoll = rng();
      var kind = kindRoll > 0.68 ? "ember" : kindRoll > 0.3 ? "ice" : "white";
      var spriteIdx = kind === "ember"
        ? 4 + Math.floor(rng() * 4)
        : kind === "ice"
          ? Math.floor(rng() * 4)
          : 8 + Math.floor(rng() * 4);
      var swirl = (rng() - 0.5) * 1.1;
      var out = 0.75 + rng() * 0.85;
      var vx = Math.cos(ang) * out - Math.sin(ang) * swirl;
      var vy = Math.sin(ang) * out * 0.92 + Math.cos(ang) * swirl - (rng() - 0.35) * 0.35;
      var vl = Math.sqrt(vx * vx + vy * vy) || 1;
      shards.push({
        x: Math.cos(ang),
        y: Math.sin(ang) * 0.94,
        r: 0.86 + rng() * 0.16,
        vx: vx / vl,
        vy: vy / vl,
        speed: 0.34 + rng() * 0.72 + big * 0.32,
        birth: Math.pow(rng(), 1.35) * 0.62,
        spin: (rng() - 0.5) * 4.6,
        rot: rng() * TAU,
        size: 7 + big * 46,
        sprite: spriteIdx,
        kind: kind,
        trail: rng() > 0.55 ? 0.6 + rng() * 0.5 : 0,
        twinkle: rng() * TAU,
        twinkleSpeed: 2 + rng() * 3.5,
        wobble: rng() * TAU
      });
    }
  }

  /* ---------- Layout: se mide solo en resize / carga / cambio de fuente ---------- */
  function refreshTextRects(stageRect) {
    var selectors = [".hero-facts", ".hero-lead", ".hero-actions", ".hero-title"];
    textRects = [];
    var header = document.querySelector(".site-header");
    if (header) {
      var hr = header.getBoundingClientRect();
      textRects.push([0, 0, width, hr.height + 6]);
    }
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (!el) continue;
      var r = el.getBoundingClientRect();
      var padY = i === 0 && isNarrow ? 16 : 8;
      textRects.push([
        r.left - stageRect.left - 10,
        r.top - stageRect.top - padY,
        r.right - stageRect.left + 10,
        r.bottom - stageRect.top + padY
      ]);
    }
  }

  function textFade(x, y) {
    var fade = 1;
    for (var i = 0; i < textRects.length; i++) {
      var r = textRects[i];
      if (x < r[0] || x > r[2] || y < r[1] || y > r[3]) continue;
      var dx = x - r[0] < r[2] - x ? x - r[0] : r[2] - x;
      var dy = y - r[1] < r[3] - y ? y - r[1] : r[3] - y;
      var d = dx < dy ? dx : dy;
      var f = d / 18;
      if (f < 0.08) f = 0.08;
      else if (f > 1) f = 1;
      if (f < fade) fade = f;
    }
    return fade;
  }

  function resizeOrbTarget() {
    var css = Math.max(64, (orbR + orbPad) * 2);
    var maxPx = isNarrow ? 600 : 880;
    var px = Math.max(64, Math.min(Math.round(css * dpr), maxPx));
    if (px !== orbPx || css !== orbCss) {
      orbCss = css;
      orbPx = px;
      orbScale = px / css;
      if (glCanvas.width !== px) {
        glCanvas.width = px;
        glCanvas.height = px;
      }
      if (orbCanvas.width !== px) {
        orbCanvas.width = px;
        orbCanvas.height = px;
      }
      glReady = false;
      glStamp = -1e9;
    }
  }

  function readProgress() {
    if (reduceMotion || track <= 1) return 0;
    var y = window.scrollY || window.pageYOffset || 0;
    var p = (y - heroTop) / track;
    return p < 0 ? 0 : p > 1 ? 1 : p;
  }

  function setHeroProgress(value) {
    var v = Math.round(value * 1000) / 1000;
    if (v === lastCssP) return;
    lastCssP = v;
    stage.style.setProperty("--hero-progress", String(v));
  }

  function measure() {
    var stageRect = stage.getBoundingClientRect();
    width = Math.max(1, Math.round(stageRect.width));
    height = Math.max(1, Math.round(stageRect.height));
    baseDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    dpr = Math.max(1, Math.min(baseDpr, dprCap));
    var pxW = Math.round(width * dpr);
    var pxH = Math.round(height * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // El orbe se posiciona con offset* (layout), inmune a transforms y al scroll.
    // CSS lo centra con translate(-50%, -50%): su centro es offsetLeft/offsetTop.
    var ow = orb ? orb.offsetWidth : 0;
    var oh = orb ? orb.offsetHeight : 0;
    if (ow > 0 && oh > 0) {
      restCx = orb.offsetLeft;
      restCy = orb.offsetTop;
      orbR = Math.max(48, Math.min(ow, oh) * 0.5);
    } else {
      restCx = width * 0.5;
      restCy = height * 0.48;
      orbR = Math.max(48, Math.min(width, height) * 0.19);
    }
    orbPad = Math.round(Math.max(orbR * 2.55, Math.min(width, height) * 0.22));
    resizeOrbTarget();
    refreshTextRects(stageRect);

    heroTop = hero.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0);
    track = hero.offsetHeight - window.innerHeight;
    targetProgress = readProgress();
    progress = targetProgress;
    setHeroProgress(progress);
  }

  function levitation(t, energy) {
    if (reduceMotion) return { x: restCx, y: restCy, scale: 1, glow: 1 };
    var sh = energy * 0.9; // temblor mínimo cuando el orbe se carga
    return {
      x: restCx + Math.sin(t * 0.47) * orbR * 0.02 + Math.sin(t * 9.1) * sh,
      y: restCy + Math.sin(t * 0.9) * orbR * 0.058 + Math.sin(t * 1.63) * orbR * 0.014 + Math.cos(t * 8.3) * sh,
      scale: 1 + Math.sin(t * 1.12) * 0.02,
      glow: 0.92 + Math.sin(t * 1.05) * 0.08
    };
  }

  /* El plasma se re-renderiza cada ~32 ms y se copia a un canvas cacheado;
     el resto de los frames solo dibuja ese cache. */
  function drawOrb(cx, cy, scale, t, energy, alpha, now) {
    if (alpha <= 0.02) return;
    var due = !glReady || now - glStamp >= GL_EVERY;
    if (useGl) {
      if (due) {
        renderOrbGl(t, energy, alpha * (0.92 + energy * 0.08));
        orbCtx.setTransform(1, 0, 0, 1, 0, 0);
        orbCtx.globalAlpha = 1;
        orbCtx.globalCompositeOperation = "source-over";
        orbCtx.clearRect(0, 0, orbPx, orbPx);
        orbCtx.drawImage(glCanvas, 0, 0);
        glStamp = now;
        glReady = true;
      }
    } else if (due) {
      renderOrbFallback(t, energy, alpha);
      glStamp = now;
      glReady = true;
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.drawImage(orbCanvas, -orbCss * 0.5, -orbCss * 0.5, orbCss, orbCss);
    ctx.restore();
  }

  /* ---------- Dibujo de partículas ---------- */
  function drawAmbient(cx, cy, t, p, energy) {
    var accel = 1 + energy * 1.8 + clamp((p - 0.12) / 0.5, 0, 1) * 1.4;
    var fade = clamp((p - 0.72) / 0.28, 0, 1);
    var sizeScale = isNarrow ? 0.86 : 1;
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    for (var i = 0; i < ambient.length; i++) {
      var a = ambient[i];
      var angle = a.angle + t * a.orbit * accel;
      var radius = a.radius * orbR * (1 + energy * 0.06);
      var x = cx + Math.cos(angle) * radius;
      var y = cy + Math.sin(angle) * radius * 0.92 + Math.sin(t * a.bob + a.phase) * (3.5 + a.depth * 4);
      var tw = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * a.twinkleSpeed + a.twinkle));
      var alpha = (0.52 + (1 - a.depth) * 0.4) * tw * (1 - fade * 0.85) * textFade(x, y);
      if (p > 0.12) alpha *= 0.72;
      if (alpha <= 0.03) continue;
      var sp = sprites[a.kind];
      var d = a.size * 6.4 * sizeScale;
      if (a.glow) {
        var gd = a.size * 12 * sizeScale;
        ctx.globalAlpha = alpha * 0.8;
        ctx.drawImage(sp.glow, x - gd * 0.5, y - gd * 0.5, gd, gd);
      }
      ctx.globalAlpha = alpha;
      ctx.drawImage(sp.dot, x - d * 0.5, y - d * 0.5, d, d);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawShards(cx, cy, scale, shatter, fade, t) {
    if (shatter <= 0.001) return;
    var sizeScale = isNarrow ? 0.8 : 1;
    var list = sprites.shards;
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    for (var i = 0; i < shards.length; i++) {
      var s = shards[i];
      var local = (shatter - s.birth) / (1 - s.birth);
      if (local <= 0) continue;
      if (local > 1) local = 1;
      // Desprendimiento: salida rápida y frenado (ejecta con arrastre).
      var fly = (1 - Math.exp(-4.4 * local)) / 0.9877;
      var drift = fly * s.speed * orbR * 1.25 + fade * s.speed * orbR * 0.55;
      var sx = cx + s.x * s.r * orbR * scale;
      var sy = cy + s.y * s.r * orbR * scale;
      var wob = Math.sin(t * 1.6 + s.wobble) * fly * 3;
      var x = sx + s.vx * drift - s.vy * wob;
      var y = sy + s.vy * drift + s.vx * wob;
      var born = local * 5;
      if (born > 1) born = 1;
      var alpha = born * (1 - fade * 0.92) * (0.86 + 0.14 * Math.sin(t * s.twinkleSpeed + s.twinkle)) * textFade(x, y);
      if (alpha <= 0.02) continue;
      var size = s.size * (0.5 + 0.5 * born) * (1 - fade * 0.35) * sizeScale;
      var ang = s.rot + fly * s.spin;
      var ca = Math.cos(ang);
      var sa = Math.sin(ang);
      if (s.trail && fly > 0.05) {
        // Estela corta en la dirección de salida.
        var tailLen = s.trail * s.speed * orbR * 0.55 * (1 - fade * 0.5) * sizeScale;
        var tx = -s.vx;
        var ty = -s.vy;
        ctx.setTransform(dpr * tx, dpr * ty, -dpr * ty, dpr * tx, dpr * x, dpr * y);
        ctx.globalAlpha = alpha * 0.26;
        ctx.drawImage(sprites[s.kind].streak, 0, -size * 0.16, tailLen, size * 0.32);
      }
      var half = size * 0.62;
      ctx.setTransform(dpr * ca, dpr * sa, -dpr * sa, dpr * ca, dpr * x, dpr * y);
      ctx.globalAlpha = alpha;
      ctx.drawImage(list[s.sprite], -half, -half, half * 2, half * 2);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawSparks(cx, cy, t, p) {
    var burst = clamp((p - 0.12) / 0.53, 0, 1);
    var fade = clamp((p - 0.65) / 0.35, 0, 1);
    if (burst <= 0.001) return;
    var sizeScale = isNarrow ? 0.86 : 1;
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    for (var i = 0; i < sparks.length; i++) {
      var s = sparks[i];
      var local = (burst - s.delay) / (1 - s.delay);
      if (local <= 0) continue;
      if (local > 1) local = 1;
      var travel = easeOutCubic(local) * s.speed * s.drag;
      var dist = s.originR * orbR + travel * orbR * 1.42 + fade * s.speed * orbR * 0.6;
      var ang = s.angle + s.spin * local * 0.35;
      var ca = Math.cos(ang);
      var sa = Math.sin(ang);
      var x = cx + ca * dist;
      var y = cy + sa * dist * 0.94 + s.lift * local * orbR;
      var tw = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * s.twinkleSpeed + s.twinkle));
      var alpha = tw * (1 - fade * 0.9) * clamp(local * 3, 0, 1) * textFade(x, y);
      if (alpha <= 0.03) continue;
      var size = s.size * (1 + local * 0.12) * sizeScale;
      var sp = sprites[s.kind];
      // Cola
      var vx = ca;
      var vy = sa * 0.94 + s.lift * 0.9;
      var vl = Math.sqrt(vx * vx + vy * vy) || 1;
      var tx = -vx / vl;
      var ty = -vy / vl;
      var len = size * 6.8 * s.trail * (0.45 + 0.55 * local);
      var th = size * 1.1 > 1.2 ? size * 1.1 : 1.2;
      ctx.setTransform(dpr * tx, dpr * ty, -dpr * ty, dpr * tx, dpr * x, dpr * y);
      ctx.globalAlpha = alpha * 0.5;
      ctx.drawImage(sp.streak, 0, -th * 0.5, len, th);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Halo + núcleo
      var gd = size * 13;
      ctx.globalAlpha = alpha * 0.75;
      ctx.drawImage(sp.glow, x - gd * 0.5, y - gd * 0.5, gd, gd);
      var d = size * 6.4;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sp.dot, x - d * 0.5, y - d * 0.5, d, d);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function draw(t, now) {
    ctx.clearRect(0, 0, width, height);
    if (!orbR) return;
    var p = reduceMotion ? 0 : progress;
    var energy = clamp(p / 0.12, 0, 1);
    var shatter = clamp((p - 0.12) / 0.53, 0, 1);
    var fade = clamp((p - 0.65) / 0.35, 0, 1);
    var pose = levitation(t, energy);
    var intact = 1 - clamp((p - 0.12) / 0.36, 0, 1);
    drawOrb(pose.x, pose.y, pose.scale * (1 - shatter * 0.08), t, energy, intact * pose.glow * (1 - fade * 0.35), now);
    drawShards(pose.x, pose.y, pose.scale, shatter, fade, t);
    drawAmbient(pose.x, pose.y, t, p, energy);
    drawSparks(pose.x, pose.y, t, p);
  }

  /* ---------- Loop ---------- */
  function frame(now) {
    if (!running) return;
    var dt = last ? (now - last) / 1000 : 0.016;
    last = now;
    if (dt > 0.05) dt = 0.05;
    elapsed += dt;
    targetProgress = readProgress();
    var diff = targetProgress - progress;
    if (diff !== 0) {
      progress += diff * Math.min(1, dt * 16);
      if (Math.abs(targetProgress - progress) < 0.0006) progress = targetProgress;
    }
    setHeroProgress(progress);
    draw(elapsed, now);

    // Calidad adaptativa: si el promedio de frame supera 27 ms,
    // se baja la densidad del canvas principal un escalón.
    frameAvg += (dt - frameAvg) * 0.05;
    if (frameAvg > 0.027 && dpr > 1 && elapsed - lastQualityDrop > 1.6) {
      lastQualityDrop = elapsed;
      dprCap = Math.max(1, Math.round((dpr - 0.25) * 100) / 100);
      measure();
    }
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (reduceMotion) {
      running = false;
      elapsed = 0.4;
      setHeroProgress(0);
      draw(0.4, 0);
      return;
    }
    if (running) return;
    targetProgress = readProgress();
    progress = targetProgress;
    setHeroProgress(progress);
    glStamp = -1e9;
    if (!visible || document.hidden) return;
    running = true;
    last = 0;
    frameAvg = 0.016;
    raf = window.requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
  }

  function syncTheme() {
    var next = isLightTheme();
    if (next === light) return;
    light = next;
    buildSprites();
    glStamp = -1e9;
    if (!running) draw(elapsed, performance.now());
  }

  var resizeRaf = 0;
  function onResize() {
    if (resizeRaf) return;
    resizeRaf = window.requestAnimationFrame(function () {
      resizeRaf = 0;
      var narrowNow = window.innerWidth < 720;
      if (narrowNow !== isNarrow) {
        isNarrow = narrowNow;
        rebuildParticles();
        buildShards();
      }
      measure();
      if (!running) draw(elapsed, performance.now());
    });
  }

  /* ---------- Arranque ---------- */
  useGl = initGl();
  light = isLightTheme();
  isNarrow = window.innerWidth < 720;
  buildSprites();
  rebuildParticles();
  buildShards();
  measure();
  stage.classList.add("is-live");
  start();

  window.addEventListener("resize", onResize, { passive: true });
  window.addEventListener("orientationchange", onResize, { passive: true });
  window.addEventListener("load", function () {
    measure();
    if (!running) draw(elapsed, performance.now());
  });

  if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
    document.fonts.ready.then(function () {
      measure();
      if (!running) draw(elapsed, performance.now());
    });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop();
    else start();
  });

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      visible = Boolean(entries[0] && entries[0].isIntersecting);
      // Pausa también las animaciones CSS decorativas cuando el hero sale de pantalla.
      hero.classList.toggle("is-offscreen", !visible);
      if (visible) start();
      else stop();
    }, { threshold: 0.01 });
    io.observe(hero);
  }

  if (window.MutationObserver) {
    var themeObserver = new MutationObserver(syncTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"]
    });
  }

  if (window.matchMedia) {
    var motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    var onMotionChange = function () {
      reduceMotion = Boolean(motionQuery.matches);
      stop();
      start();
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener("change", onMotionChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
  }
})();
