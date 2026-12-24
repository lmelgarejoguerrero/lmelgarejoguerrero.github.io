/* Lucas Melgarejo · lucasmelgarejo.me
   Orbe de plasma volumétrico (WebGL2) con levitación, partículas
   y fractura en microfragmentos luminosos al scrollear.
   Sin dependencias. El progreso sale del track sticky y se revierte
   al subir. Reduced-motion deja el orbe luminoso estático.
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

  var glCanvas = document.createElement("canvas");
  var gl = glCanvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true
  });
  var orbCanvas = document.createElement("canvas");
  var orbCtx = orbCanvas.getContext("2d", { alpha: true });
  var program = null;
  var uniforms = null;
  var useGl = Boolean(gl);

  var ambient = [];
  var sparks = [];
  var shards = [];
  var textRects = [];
  var width = 0;
  var height = 0;
  var dpr = 1;
  var restCx = 0;
  var restCy = 0;
  var orbR = 0;
  var orbPad = 0;
  var raf = 0;
  var running = false;
  var visible = true;
  var last = 0;
  var elapsed = 0;
  var light = false;
  var targetProgress = 0;
  var progress = 0;

  var VERT = "#version 300 es\n" +
    "const vec2 verts[3] = vec2[3](vec2(-1.0,-1.0), vec2(3.0,-1.0), vec2(-1.0,3.0));\n" +
    "out vec2 v_uv;\n" +
    "void main(){\n" +
    "  vec2 p = verts[gl_VertexID];\n" +
    "  v_uv = p * 0.5 + 0.5;\n" +
    "  gl_Position = vec4(p, 0.0, 1.0);\n" +
    "}\n";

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
    "  float a = 0.52;\n" +
    "  for(int i = 0; i < 4; i++){\n" +
    "    v += a * noise(p);\n" +
    "    p = p * 2.02 + vec3(1.7, 9.2, 3.1);\n" +
    "    a *= 0.5;\n" +
    "  }\n" +
    "  return v;\n" +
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
    "  vec3 warp = vec3(\n" +
    "    fbm(q + vec3(0.0, t * 0.12, 0.4)),\n" +
    "    fbm(q + vec3(3.7, 1.4, -t * 0.1)),\n" +
    "    fbm(q + vec3(1.9, 7.6, 2.2))\n" +
    "  );\n" +
    "  float silk = fbm(q + warp * 1.25);\n" +
    "  float silk2 = fbm(q * 1.28 + warp.yzx * 1.05 - vec3(t * 0.04));\n" +
    "  float current = smoothstep(0.32, 0.66, silk);\n" +
    "  float current2 = smoothstep(0.34, 0.68, silk2);\n" +
    "  float wrap = 0.5 + 0.5 * sin(lat * 4.6 + warp.x * 2.3 + lon * 1.45 + t * 0.7);\n" +
    "  wrap = smoothstep(0.16, 0.86, wrap);\n" +
    "  float warm = smoothstep(-0.08, 0.62, n.x * 0.95 + (warp.y - 0.5) * 0.4);\n" +
    "  float cool = 1.0 - warm * 0.82;\n" +
    "  vec3 dark = mix(vec3(0.008, 0.012, 0.024), vec3(0.36, 0.32, 0.28), u_light);\n" +
    "  vec3 slate = mix(vec3(0.03, 0.045, 0.08), vec3(0.55, 0.49, 0.42), u_light);\n" +
    "  vec3 ice = mix(vec3(0.34, 0.62, 1.0), vec3(0.12, 0.32, 0.72), u_light);\n" +
    "  vec3 mist = mix(vec3(0.86, 0.93, 1.0), vec3(0.93, 0.89, 0.82), u_light);\n" +
    "  vec3 amber = mix(vec3(1.0, 0.44, 0.12), vec3(0.78, 0.28, 0.1), u_light);\n" +
    "  vec3 ember = mix(vec3(1.0, 0.62, 0.26), vec3(0.86, 0.42, 0.18), u_light);\n" +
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
    "  col += mist * (crown * 0.7 + lower * 0.52) * mix(1.0, 0.42, u_light);\n" +
    "  col += vec3(1.0) * (crown * 0.32 + lower * 0.22) * (1.0 - u_light * 0.7);\n" +
    "  float seam = smoothstep(0.455, 0.5, abs(silk - 0.52)) * smoothstep(0.575, 0.5, abs(silk - 0.52));\n" +
    "  col += mix(mist, amber, warm) * seam * u_energy * 0.7;\n" +
    "  col *= 1.0 + u_energy * 0.28;\n" +
    "  float sphere = smoothstep(1.16, 0.7, r);\n" +
    "  float halo = exp(-r * 1.8) * 0.64;\n" +
    "  halo *= smoothstep(2.55, 1.48, r);\n" +
    "  float rim = exp(-pow((r - 0.9) * 4.6, 2.0));\n" +
    "  float tendrilNoise = fbm(vec3(sp * 1.65, t * 0.55));\n" +
    "  float tendril = smoothstep(0.46, 0.8, tendrilNoise) * smoothstep(1.5, 0.9, r) * smoothstep(0.74, 1.04, r);\n" +
    "  tendril *= smoothstep(-0.02, 0.78, sp.x);\n" +
    "  vec2 flareUv = vec2(uv.x * 0.94 + uv.y * 0.34, uv.y * 0.94 - uv.x * 0.34);\n" +
    "  float flare = exp(-abs(flareUv.y) / (u_radius * 0.042)) * exp(-abs(flareUv.x) / (u_radius * 2.05));\n" +
    "  flare *= mix(1.0, 0.48, u_light);\n" +
    "  flare *= smoothstep(3.45, 1.92, abs(flareUv.x) / u_radius);\n" +
    "  vec3 flareIce = mix(ice, vec3(0.78, 0.88, 1.0), u_light);\n" +
    "  vec3 flareAmber = mix(amber, vec3(1.0, 0.78, 0.52), u_light);\n" +
    "  vec3 flareCol = mix(flareIce, flareAmber, smoothstep(-0.45, 0.72, flareUv.x / u_radius));\n" +
    "  flareCol = mix(flareCol, vec3(1.0), exp(-abs(flareUv.x) / (u_radius * 0.32)) * mix(0.7, 0.9, u_light));\n" +
    "  float alpha = sphere * mix(0.96, 0.92, u_light) + halo * 0.52 + rim * 0.24 + tendril * 0.58 + flare * mix(0.34, 0.2, u_light);\n" +
    "  vec3 rgb = col * sphere + ice * halo * 0.34 + mist * rim * cool * 0.22 + amber * tendril * 1.0 + flareCol * flare;\n" +
    "  rgb += ice * rim * cool * 0.22;\n" +
    "  float canvasR = length((v_uv - 0.5) * 2.0);\n" +
    "  float edgeFade = smoothstep(0.98, 0.58, canvasR);\n" +
    "  alpha = clamp(alpha, 0.0, 1.0) * u_alpha * edgeFade;\n" +
    "  rgb *= edgeFade;\n" +
    "  outColor = vec4(rgb * alpha, alpha);\n" +
    "}\n";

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
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  useGl = initGl();

  function ambientCount() {
    return width < 720 ? 96 : 152;
  }

  function sparkCount() {
    return width < 720 ? 360 : 480;
  }

  function shardCount() {
    return width < 720 ? 88 : 124;
  }

  function palette() {
    if (light) {
      return {
        ice: [48, 86, 158],
        iceSoft: [92, 124, 176],
        white: [255, 248, 238],
        ember: [176, 72, 28],
        emberSoft: [196, 112, 58],
        core: [92, 82, 72]
      };
    }
    return {
      ice: [126, 178, 255],
      iceSoft: [86, 132, 230],
      white: [255, 255, 255],
      ember: [255, 132, 58],
      emberSoft: [255, 176, 96],
      core: [18, 24, 40]
    };
  }

  function rgba(rgb, a) {
    return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a + ")";
  }

  function kindColor(kind, alpha) {
    var pal = palette();
    if (kind === "ice") return rgba(pal.ice, alpha);
    if (kind === "ember") return rgba(pal.ember, alpha * 0.94);
    if (kind === "white") return rgba(pal.white, alpha);
    return rgba(pal.iceSoft, alpha * 0.88);
  }

  function refreshTextRects() {
    var stageRect = stage.getBoundingClientRect();
    var selectors = [".site-header", ".hero-facts", ".hero-lead", ".hero-actions", ".hero-title"];
    textRects = [];
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (!el) continue;
      var rect = el.getBoundingClientRect();
      textRects.push({
        left: rect.left - stageRect.left - 10,
        top: rect.top - stageRect.top - 8,
        right: rect.right - stageRect.left + 10,
        bottom: rect.bottom - stageRect.top + 8
      });
    }
  }

  function textFade(x, y) {
    var fade = 1;
    for (var i = 0; i < textRects.length; i++) {
      var rect = textRects[i];
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
      var dx = Math.min(x - rect.left, rect.right - x);
      var dy = Math.min(y - rect.top, rect.bottom - y);
      fade = Math.min(fade, clamp(Math.min(dx, dy) / 18, 0.08, 1));
    }
    return fade;
  }

  function makeAmbient() {
    var depth = Math.random();
    var kindRoll = Math.random();
    return {
      angle: Math.random() * Math.PI * 2,
      radius: rand(1.08, 1.95),
      orbit: rand(0.12, 0.42) * (Math.random() > 0.5 ? 1 : -1),
      bob: rand(0.4, 1.2),
      phase: Math.random() * Math.PI * 2,
      size: lerp(0.65, 2.4, 1 - depth) * rand(0.85, 1.15),
      depth: depth,
      kind: kindRoll > 0.72 ? "ember" : kindRoll > 0.38 ? "ice" : "white",
      twinkle: Math.random() * Math.PI * 2,
      twinkleSpeed: rand(1.1, 2.6),
      glow: Math.random() > 0.62
    };
  }

  function makeSpark(index, total) {
    var angle = (index / total) * Math.PI * 2 + rand(-0.2, 0.2);
    var kindRoll = Math.random();
    return {
      angle: angle,
      originR: rand(0.12, 0.98),
      delay: rand(0, 0.18),
      speed: rand(0.5, 1.9),
      drag: rand(0.7, 1.16),
      spin: rand(-1.5, 1.5),
      lift: rand(-0.2, 0.26),
      size: rand(0.55, 1.9),
      kind: kindRoll > 0.7 ? "ember" : kindRoll > 0.34 ? "ice" : "white",
      twinkle: Math.random() * Math.PI * 2,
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

  function buildShards() {
    var rng = mulberry32(width < 720 ? 20261226 : 20261227);
    var count = shardCount();
    shards = [];
    for (var i = 0; i < count; i++) {
      var ang = rng() * Math.PI * 2;
      var rad = Math.sqrt(rng()) * 0.92;
      var kindRoll = rng();
      shards.push({
        x: Math.cos(ang) * rad,
        y: Math.sin(ang) * rad,
        dirX: Math.cos(ang),
        dirY: Math.sin(ang),
        size: 3 + rng() * 11,
        aspect: 0.14 + rng() * 0.22,
        rot: rng() * Math.PI,
        spin: (rng() - 0.5) * 4.2,
        delay: rng() * 0.12,
        scatter: 0.7 + rng() * 0.95,
        kind: kindRoll > 0.7 ? "ember" : kindRoll > 0.36 ? "ice" : "white",
        wisp: rng() > 0.58
      });
    }
  }

  function readOrbMetrics() {
    var rect = (orb || stage).getBoundingClientRect();
    var stageRect = stage.getBoundingClientRect();
    restCx = rect.left - stageRect.left + rect.width / 2;
    restCy = rect.top - stageRect.top + rect.height / 2;
    orbR = Math.max(48, rect.width / 2);
    orbPad = Math.round(Math.max(orbR * 2.55, Math.min(width, height) * 0.22));
  }

  function readProgress() {
    if (reduceMotion) return 0;
    var rect = hero.getBoundingClientRect();
    var track = hero.offsetHeight - window.innerHeight;
    if (track <= 1) return 0;
    return clamp(-rect.top / track, 0, 1);
  }

  function setHeroProgress(value) {
    hero.style.setProperty("--hero-progress", value.toFixed(4));
  }

  function levitation(t) {
    if (reduceMotion) return { x: restCx, y: restCy, scale: 1, glow: 1 };
    return {
      x: restCx + Math.sin(t * 0.47) * orbR * 0.02,
      y: restCy + Math.sin(t * 0.9) * orbR * 0.058 + Math.sin(t * 1.63) * orbR * 0.014,
      scale: 1 + Math.sin(t * 1.12) * 0.02,
      glow: 0.92 + Math.sin(t * 1.05) * 0.08
    };
  }

  function resizeOrbTarget() {
    var size = Math.max(64, Math.round((orbR + orbPad) * 2));
    var maxSize = Math.max(64, Math.round(Math.max(width, height) * 1.2));
    size = Math.min(size, maxSize);
    var px = Math.round(size * dpr);
    if (glCanvas.width !== px || glCanvas.height !== px) {
      glCanvas.width = px;
      glCanvas.height = px;
    }
    if (orbCanvas.width !== px || orbCanvas.height !== px) {
      orbCanvas.width = px;
      orbCanvas.height = px;
      if (orbCtx) orbCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function resize() {
    var rect = stage.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    light = isLightTheme();
    if (!ambient.length) rebuildParticles();
    readOrbMetrics();
    resizeOrbTarget();
    refreshTextRects();
    if (!shards.length) buildShards();
    targetProgress = readProgress();
    progress = targetProgress;
    setHeroProgress(progress);
    draw(elapsed);
  }

  function renderOrbGl(t, energy, alpha) {
    var size = glCanvas.width;
    var css = size / dpr;
    gl.viewport(0, 0, size, size);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.uniform2f(uniforms.res, css, css);
    gl.uniform1f(uniforms.time, reduceMotion ? 0.4 : t);
    gl.uniform1f(uniforms.energy, energy);
    gl.uniform1f(uniforms.light, light ? 1 : 0);
    gl.uniform1f(uniforms.alpha, alpha);
    gl.uniform1f(uniforms.radius, orbR);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function renderOrbFallback(t, energy, alpha) {
    if (!orbCtx) return;
    var size = orbCanvas.width / dpr;
    var cx = size / 2;
    var cy = size / 2;
    var r = orbR;
    var pal = palette();
    orbCtx.clearRect(0, 0, size, size);
    orbCtx.globalAlpha = alpha;
    var bloom = orbCtx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 2.15);
    bloom.addColorStop(0, rgba(pal.ice, light ? 0.16 : 0.28));
    bloom.addColorStop(0.62, rgba(pal.ice, light ? 0.06 : 0.1));
    bloom.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = bloom;
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r * 2.15, 0, Math.PI * 2);
    orbCtx.fill();
    var core = orbCtx.createRadialGradient(cx - r * 0.22, cy - r * 0.28, r * 0.08, cx, cy, r * 1.02);
    if (light) {
      core.addColorStop(0, "rgba(214,204,190,0.5)");
      core.addColorStop(0.55, "rgba(148,136,122,0.55)");
      core.addColorStop(1, "rgba(92,82,72,0)");
    } else {
      core.addColorStop(0, "rgba(28,40,68,0.42)");
      core.addColorStop(0.55, "rgba(8,10,18,0.7)");
      core.addColorStop(1, "rgba(2,3,6,0)");
    }
    orbCtx.fillStyle = core;
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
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
      orbCtx.arc(x, y, r * 0.55, 0, Math.PI * 2);
      orbCtx.fill();
    }
    orbCtx.filter = "none";
    orbCtx.globalCompositeOperation = "source-over";
    orbCtx.globalAlpha = 1;
  }

  function drawOrb(cx, cy, scale, t, energy, alpha) {
    if (alpha <= 0.02) return;
    resizeOrbTarget();
    var size = (useGl ? glCanvas.width : orbCanvas.width) / dpr;
    if (useGl) renderOrbGl(t, energy, alpha * (0.92 + energy * 0.08));
    else renderOrbFallback(t, energy, alpha);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.drawImage(useGl ? glCanvas : orbCanvas, -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  function drawShards(cx, cy, scale, shatter, fade, t) {
    if (shatter <= 0.001) return;
    ctx.save();
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    for (var i = 0; i < shards.length; i++) {
      var shard = shards[i];
      var local = clamp((shatter - shard.delay) / Math.max(0.001, 1 - shard.delay), 0, 1);
      if (local <= 0) continue;
      var fly = easeOutCubic(local);
      var dist = fly * shard.scatter * orbR * 1.35 + fade * shard.scatter * orbR * 0.7;
      var x = cx + shard.x * orbR * scale + shard.dirX * dist;
      var y = cy + shard.y * orbR * scale + shard.dirY * dist + Math.sin(t * 1.5 + i) * fly * 3;
      var alpha = (1 - fade * 0.9) * clamp(local * 4, 0, 1) * (shard.wisp ? 0.72 : 0.95) * textFade(x, y);
      var size = shard.size * (1 - fade * 0.45) * (width < 720 ? 0.9 : 1);
      if (alpha <= 0.03 || size < 1.2) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(shard.rot + fly * shard.spin);
      ctx.globalAlpha = alpha * 0.22;
      ctx.fillStyle = kindColor(shard.kind, 1);
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 1.9, size * shard.aspect * 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      if (shard.wisp) {
        ctx.ellipse(0, 0, size * 1.05, size * shard.aspect, 0, 0, Math.PI * 2);
      } else {
        ctx.moveTo(-size * 1.15, 0);
        ctx.quadraticCurveTo(0, -size * shard.aspect, size * 1.2, 0);
        ctx.quadraticCurveTo(0, size * shard.aspect * 0.8, -size * 1.15, 0);
      }
      ctx.fill();
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = kindColor("white", 1);
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 0.28, size * shard.aspect * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawAmbient(cx, cy, t, p, energy) {
    var accel = 1 + energy * 1.8 + clamp((p - 0.12) / 0.5, 0, 1) * 1.4;
    var fade = clamp((p - 0.72) / 0.28, 0, 1);
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    for (var i = 0; i < ambient.length; i++) {
      var particle = ambient[i];
      var angle = particle.angle + t * particle.orbit * accel;
      var radius = particle.radius * orbR * (1 + energy * 0.06);
      var x = cx + Math.cos(angle) * radius;
      var y = cy + Math.sin(angle) * radius * 0.92 + Math.sin(t * particle.bob + particle.phase) * (3.5 + particle.depth * 4);
      var twinkle = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * particle.twinkleSpeed + particle.twinkle));
      var alpha = (0.52 + (1 - particle.depth) * 0.4) * twinkle * (1 - fade * 0.85) * textFade(x, y);
      if (p > 0.12) alpha *= 0.72;
      if (alpha <= 0.03) continue;
      var size = particle.size * (width < 720 ? 0.9 : 1);
      if (particle.glow) {
        ctx.beginPath();
        ctx.fillStyle = kindColor(particle.kind, alpha * 0.2);
        ctx.arc(x, y, size * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.fillStyle = kindColor(particle.kind, alpha);
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  function drawSparks(cx, cy, t, p) {
    var burst = clamp((p - 0.12) / 0.53, 0, 1);
    var fade = clamp((p - 0.65) / 0.35, 0, 1);
    if (burst <= 0.001) return;
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    for (var i = 0; i < sparks.length; i++) {
      var spark = sparks[i];
      var local = clamp((burst - spark.delay) / Math.max(0.001, 1 - spark.delay), 0, 1);
      if (local <= 0) continue;
      var travel = easeOutCubic(local) * spark.speed * spark.drag;
      var dist = spark.originR * orbR + travel * orbR * 1.42 + fade * spark.speed * orbR * 0.6;
      var angle = spark.angle + spark.spin * local * 0.35;
      var x = cx + Math.cos(angle) * dist;
      var y = cy + Math.sin(angle) * dist * 0.94 + spark.lift * local * orbR;
      var twinkle = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * spark.twinkleSpeed + spark.twinkle));
      var alpha = twinkle * (1 - fade * 0.9) * clamp(local * 3, 0, 1) * textFade(x, y);
      if (alpha <= 0.03) continue;
      var size = spark.size * (1 + local * 0.12);
      ctx.beginPath();
      ctx.strokeStyle = kindColor(spark.kind, alpha * 0.32);
      ctx.lineWidth = Math.max(0.5, size * 0.5);
      ctx.moveTo(x, y);
      ctx.lineTo(x - Math.cos(angle) * size * 6.2 * spark.trail, y - Math.sin(angle) * size * 6.2 * spark.trail);
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = kindColor(spark.kind, alpha * 0.2);
      ctx.arc(x, y, size * 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = kindColor(spark.kind, alpha);
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }

  function draw(t) {
    ctx.clearRect(0, 0, width, height);
    if (!orbR) return;
    refreshTextRects();
    var p = reduceMotion ? 0 : progress;
    var energy = clamp(p / 0.12, 0, 1);
    var shatter = clamp((p - 0.12) / 0.53, 0, 1);
    var fade = clamp((p - 0.65) / 0.35, 0, 1);
    var pose = levitation(t);
    var intact = 1 - clamp((p - 0.12) / 0.36, 0, 1);
    drawOrb(pose.x, pose.y, pose.scale * (1 - shatter * 0.08), t, energy, intact * pose.glow * (1 - fade * 0.35));
    drawShards(pose.x, pose.y, pose.scale, shatter, fade, t);
    drawAmbient(pose.x, pose.y, t, p, energy);
    drawSparks(pose.x, pose.y, t, p);
  }

  function frame(now) {
    if (!running) return;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    elapsed += dt;
    targetProgress = readProgress();
    progress += (targetProgress - progress) * Math.min(1, dt * 10);
    if (Math.abs(targetProgress - progress) < 0.0008) progress = targetProgress;
    setHeroProgress(progress);
    readOrbMetrics();
    draw(elapsed);
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (running || !visible || document.hidden) {
      targetProgress = readProgress();
      progress = targetProgress;
      setHeroProgress(progress);
      draw(elapsed);
      return;
    }
    if (reduceMotion) {
      targetProgress = 0;
      progress = 0;
      setHeroProgress(0);
      draw(0.4);
      return;
    }
    running = true;
    last = 0;
    raf = window.requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (raf) window.cancelAnimationFrame(raf);
    raf = 0;
  }

  function syncTheme() {
    light = isLightTheme();
    draw(elapsed);
  }

  resize();
  stage.classList.add("is-live");
  start();

  window.addEventListener("scroll", function () {
    targetProgress = readProgress();
    if (!running) {
      progress = targetProgress;
      setHeroProgress(progress);
      draw(elapsed);
    }
  }, { passive: true });

  window.addEventListener("resize", function () {
    rebuildParticles();
    shards = [];
    resize();
    if (!running) draw(elapsed);
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop();
    else start();
  });

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      visible = Boolean(entries[0] && entries[0].isIntersecting);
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
