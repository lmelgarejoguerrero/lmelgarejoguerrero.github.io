/* Lucas Melgarejo · lucasmelgarejo.me
   Orbe de plasma del hero: cintas de luz, levitación, partículas
   y fractura real en fragmentos Voronoi al scrollear.
   Canvas 2D, sin dependencias. El progreso sale del track sticky
   y se revierte al subir. Reduced-motion deja el orbe luminoso estático.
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

  var orbCanvas = document.createElement("canvas");
  var orbCtx = orbCanvas.getContext("2d", { alpha: true });
  if (!orbCtx) return;

  var ambient = [];
  var sparks = [];
  var shards = [];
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
  var orbDirty = true;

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

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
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

  function ambientCount() {
    return width < 720 ? 92 : 148;
  }

  function sparkCount() {
    return width < 720 ? 320 : 460;
  }

  function shardTarget() {
    return width < 720 ? 26 : 34;
  }

  function palette() {
    if (light) {
      return {
        core0: "rgba(46, 40, 32, 0.78)",
        core1: "rgba(28, 24, 18, 0.9)",
        core2: "rgba(16, 13, 10, 0.96)",
        ice: [46, 92, 176],
        iceSoft: [88, 132, 204],
        white: [255, 250, 242],
        ember: [196, 72, 18],
        emberSoft: [224, 128, 52],
        rim: "rgba(31, 74, 156, 0.62)",
        crack: "rgba(255, 244, 220, 0.88)",
        glowIce: "rgba(31, 74, 156, 0.22)",
        glowEmber: "rgba(184, 58, 11, 0.2)"
      };
    }
    return {
      core0: "rgba(18, 28, 48, 0.5)",
      core1: "rgba(7, 10, 18, 0.78)",
      core2: "rgba(2, 3, 6, 0.92)",
      ice: [126, 178, 255],
      iceSoft: [86, 132, 230],
      white: [255, 255, 255],
      ember: [255, 132, 58],
      emberSoft: [255, 176, 96],
      rim: "rgba(186, 214, 255, 0.7)",
      crack: "rgba(255, 255, 255, 0.92)",
      glowIce: "rgba(92, 146, 255, 0.46)",
      glowEmber: "rgba(255, 122, 48, 0.42)"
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

  function makeAmbient() {
    var depth = Math.random();
    var kindRoll = Math.random();
    return {
      angle: Math.random() * Math.PI * 2,
      radius: rand(1.08, 1.92),
      orbit: rand(0.12, 0.42) * (Math.random() > 0.5 ? 1 : -1),
      bob: rand(0.4, 1.2),
      phase: Math.random() * Math.PI * 2,
      size: lerp(0.7, 2.7, 1 - depth) * rand(0.85, 1.2),
      depth: depth,
      kind: kindRoll > 0.72 ? "ember" : kindRoll > 0.38 ? "ice" : "white",
      twinkle: Math.random() * Math.PI * 2,
      twinkleSpeed: rand(1.1, 2.6),
      glow: Math.random() > 0.62
    };
  }

  function makeSpark(index, total) {
    var angle = (index / total) * Math.PI * 2 + rand(-0.18, 0.18);
    var kindRoll = Math.random();
    return {
      angle: angle,
      originR: rand(0.18, 0.98),
      delay: rand(0, 0.16),
      speed: rand(0.55, 1.85),
      drag: rand(0.72, 1.18),
      spin: rand(-1.4, 1.4),
      lift: rand(-0.22, 0.28),
      size: rand(0.7, 2.4),
      kind: kindRoll > 0.7 ? "ember" : kindRoll > 0.34 ? "ice" : "white",
      twinkle: Math.random() * Math.PI * 2,
      twinkleSpeed: rand(1.4, 3.2),
      trail: rand(0.35, 1)
    };
  }

  function rebuildParticles() {
    var i;
    ambient = [];
    sparks = [];
    for (i = 0; i < ambientCount(); i++) ambient.push(makeAmbient());
    for (i = 0; i < sparkCount(); i++) sparks.push(makeSpark(i, sparkCount()));
  }

  function circlePolygon(sides) {
    var pts = [];
    for (var i = 0; i < sides; i++) {
      var a = (i / sides) * Math.PI * 2;
      pts.push({ x: Math.cos(a), y: Math.sin(a) });
    }
    return pts;
  }

  function clipHalfPlane(poly, nx, ny, c) {
    if (!poly.length) return poly;
    var out = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i];
      var b = poly[(i + 1) % poly.length];
      var da = nx * a.x + ny * a.y - c;
      var db = nx * b.x + ny * b.y - c;
      var ain = da <= 1e-7;
      var bin = db <= 1e-7;
      if (ain && bin) {
        out.push(b);
      } else if (ain && !bin) {
        var t1 = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 });
      } else if (!ain && bin) {
        var t2 = da / (da - db);
        out.push({ x: a.x + (b.x - a.x) * t2, y: a.y + (b.y - a.y) * t2 });
        out.push(b);
      }
    }
    return out;
  }

  function polygonCentroid(poly) {
    var area = 0;
    var cx = 0;
    var cy = 0;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i];
      var b = poly[(i + 1) % poly.length];
      var cross = a.x * b.y - b.x * a.y;
      area += cross;
      cx += (a.x + b.x) * cross;
      cy += (a.y + b.y) * cross;
    }
    area *= 0.5;
    if (Math.abs(area) < 1e-6) {
      return { x: poly[0].x, y: poly[0].y, area: 0 };
    }
    return { x: cx / (6 * area), y: cy / (6 * area), area: Math.abs(area) };
  }

  function buildShards() {
    var rng = mulberry32(width < 720 ? 20261224 : 20261225);
    var count = shardTarget();
    var seeds = [];
    var i;
    var j;
    seeds.push({ x: 0, y: 0 });
    while (seeds.length < count) {
      var ang = rng() * Math.PI * 2;
      var rad = Math.sqrt(rng()) * 0.92;
      var sx = Math.cos(ang) * rad;
      var sy = Math.sin(ang) * rad;
      var ok = true;
      for (i = 0; i < seeds.length; i++) {
        var dx = sx - seeds[i].x;
        var dy = sy - seeds[i].y;
        if (dx * dx + dy * dy < 0.045) {
          ok = false;
          break;
        }
      }
      if (ok) seeds.push({ x: sx, y: sy });
    }

    var disk = circlePolygon(72);
    shards = [];
    for (i = 0; i < seeds.length; i++) {
      var cell = disk.slice();
      for (j = 0; j < seeds.length; j++) {
        if (i === j) continue;
        var nx = seeds[j].x - seeds[i].x;
        var ny = seeds[j].y - seeds[i].y;
        var c = nx * (seeds[i].x + seeds[j].x) * 0.5 + ny * (seeds[i].y + seeds[j].y) * 0.5;
        cell = clipHalfPlane(cell, nx, ny, c);
        if (cell.length < 3) break;
      }
      if (cell.length < 3) continue;
      var cen = polygonCentroid(cell);
      if (cen.area < 0.012) continue;
      var dist = Math.sqrt(cen.x * cen.x + cen.y * cen.y) || 0.001;
      shards.push({
        poly: cell,
        cx: cen.x,
        cy: cen.y,
        area: cen.area,
        dirX: cen.x / dist,
        dirY: cen.y / dist,
        delay: rng() * 0.1,
        scatter: 0.72 + rng() * 0.85,
        spin: (rng() - 0.5) * 2.4,
        tilt: (rng() - 0.5) * 0.35,
        depth: 0.7 + rng() * 0.6
      });
    }
  }

  function readOrbMetrics() {
    var rect = (orb || stage).getBoundingClientRect();
    var stageRect = stage.getBoundingClientRect();
    restCx = rect.left - stageRect.left + rect.width / 2;
    restCy = rect.top - stageRect.top + rect.height / 2;
    orbR = Math.max(48, rect.width / 2);
    orbPad = Math.round(orbR * 0.72);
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
    if (reduceMotion) {
      return { x: restCx, y: restCy, scale: 1, glow: 1 };
    }
    return {
      x: restCx + Math.sin(t * 0.47) * orbR * 0.02,
      y: restCy + Math.sin(t * 0.9) * orbR * 0.058 + Math.sin(t * 1.63) * orbR * 0.014,
      scale: 1 + Math.sin(t * 1.12) * 0.02,
      glow: 0.92 + Math.sin(t * 1.05) * 0.08
    };
  }

  function resizeOrbCanvas() {
    var size = Math.max(64, Math.round((orbR + orbPad) * 2));
    orbCanvas.width = Math.round(size * dpr);
    orbCanvas.height = Math.round(size * dpr);
    orbCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    orbDirty = true;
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
    resizeOrbCanvas();
    if (!shards.length) buildShards();
    targetProgress = readProgress();
    progress = targetProgress;
    setHeroProgress(progress);
    draw(elapsed);
  }

  function drawRibbon(c, cx, cy, r, t, ribbon, energy) {
    var steps = 84;
    var prev = null;
    c.lineCap = "round";
    c.lineJoin = "round";
    for (var i = 0; i <= steps; i++) {
      var u = i / steps;
      var lon = ribbon.phase + t * ribbon.speed * (1 + energy * 0.55) + u * ribbon.twist;
      var lat = ribbon.lat + Math.sin(lon * ribbon.freq + t * 0.65) * ribbon.amp;
      var x3 = Math.sin(lon) * Math.cos(lat);
      var y3 = Math.sin(lat);
      var z3 = Math.cos(lon) * Math.cos(lat);
      var x = cx + x3 * r * ribbon.rad;
      var y = cy + y3 * r * ribbon.rad * 0.96;
      var front = clamp((z3 + 0.22) / 1.22, 0, 1);
      if (prev && front > 0.03) {
        var fade = front * front;
        c.strokeStyle = rgba(ribbon.rgb, ribbon.alpha * fade);
        c.lineWidth = ribbon.width * (0.42 + front * 0.78) * (1 + energy * 0.16);
        c.beginPath();
        c.moveTo(prev.x, prev.y);
        c.lineTo(x, y);
        c.stroke();
      }
      prev = { x: x, y: y };
    }
  }

  function renderOrbTexture(t, energy) {
    var pal = palette();
    var size = orbCanvas.width / dpr;
    var cx = size / 2;
    var cy = size / 2;
    var r = orbR;
    var swirl = reduceMotion ? 0.35 : t;

    orbCtx.clearRect(0, 0, size, size);

    var bloom = orbCtx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.55);
    bloom.addColorStop(0, pal.glowIce);
    bloom.addColorStop(0.45, light ? "rgba(31,74,156,0.08)" : "rgba(70,110,210,0.16)");
    bloom.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = bloom;
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r * 1.55, 0, Math.PI * 2);
    orbCtx.fill();

    var emberBloom = orbCtx.createRadialGradient(cx + r * 0.42, cy + r * 0.18, r * 0.05, cx + r * 0.2, cy, r * 1.35);
    emberBloom.addColorStop(0, pal.glowEmber);
    emberBloom.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = emberBloom;
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r * 1.4, 0, Math.PI * 2);
    orbCtx.fill();

    orbCtx.save();
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r, 0, Math.PI * 2);
    orbCtx.clip();

    var core = orbCtx.createRadialGradient(cx - r * 0.28, cy - r * 0.32, r * 0.06, cx, cy, r);
    core.addColorStop(0, pal.core0);
    core.addColorStop(0.42, pal.core1);
    core.addColorStop(1, pal.core2);
    orbCtx.fillStyle = core;
    orbCtx.fillRect(cx - r, cy - r, r * 2, r * 2);

    orbCtx.globalCompositeOperation = "lighter";

    var hazeA = orbCtx.createRadialGradient(
      cx + Math.cos(swirl * 0.35) * r * 0.22,
      cy + Math.sin(swirl * 0.28) * r * 0.18,
      r * 0.04,
      cx,
      cy,
      r * 0.92
    );
    hazeA.addColorStop(0, rgba(pal.iceSoft, light ? 0.34 : 0.38));
    hazeA.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = hazeA;
    orbCtx.fillRect(cx - r, cy - r, r * 2, r * 2);

    var hazeB = orbCtx.createRadialGradient(
      cx + r * 0.34,
      cy + Math.sin(swirl * 0.4) * r * 0.2,
      r * 0.02,
      cx + r * 0.2,
      cy,
      r * 0.8
    );
    hazeB.addColorStop(0, rgba(pal.emberSoft, light ? 0.36 : 0.42));
    hazeB.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = hazeB;
    orbCtx.fillRect(cx - r, cy - r, r * 2, r * 2);

    var ribbons = [
      { lat: -0.38, amp: 0.26, freq: 1.35, twist: 5.6, speed: 0.52, phase: 0.2, rad: 0.9, width: r * 0.22, rgb: pal.ice, alpha: light ? 0.28 : 0.26 },
      { lat: 0.16, amp: 0.3, freq: 1.05, twist: -4.8, speed: -0.4, phase: 1.4, rad: 0.86, width: r * 0.16, rgb: pal.white, alpha: light ? 0.16 : 0.18 },
      { lat: 0.46, amp: 0.2, freq: 1.65, twist: 3.9, speed: 0.34, phase: 2.3, rad: 0.88, width: r * 0.17, rgb: pal.ember, alpha: light ? 0.3 : 0.3 },
      { lat: -0.06, amp: 0.36, freq: 0.92, twist: 6.4, speed: 0.26, phase: 3.1, rad: 0.76, width: r * 0.13, rgb: pal.iceSoft, alpha: light ? 0.26 : 0.24 },
      { lat: 0.3, amp: 0.22, freq: 2.05, twist: -5.2, speed: -0.48, phase: 0.8, rad: 0.82, width: r * 0.11, rgb: pal.emberSoft, alpha: light ? 0.28 : 0.3 },
      { lat: -0.52, amp: 0.18, freq: 1.28, twist: 4.4, speed: 0.6, phase: 4.4, rad: 0.94, width: r * 0.048, rgb: pal.white, alpha: light ? 0.36 : 0.46 },
      { lat: 0.04, amp: 0.28, freq: 1.75, twist: -3.6, speed: 0.72, phase: 5.2, rad: 0.7, width: r * 0.042, rgb: pal.ice, alpha: light ? 0.48 : 0.66 },
      { lat: 0.56, amp: 0.16, freq: 1.48, twist: 2.9, speed: -0.31, phase: 1.9, rad: 0.92, width: r * 0.048, rgb: pal.ember, alpha: light ? 0.46 : 0.6 },
      { lat: -0.22, amp: 0.2, freq: 1.9, twist: 7.1, speed: 0.44, phase: 2.7, rad: 0.8, width: r * 0.028, rgb: pal.white, alpha: light ? 0.28 : 0.4 }
    ];

    var i;
    orbCtx.save();
    orbCtx.filter = "blur(7px)";
    for (i = 0; i < 5; i++) drawRibbon(orbCtx, cx, cy, r, swirl, ribbons[i], energy);
    orbCtx.restore();
    orbCtx.globalCompositeOperation = "lighter";
    for (i = 0; i < ribbons.length; i++) drawRibbon(orbCtx, cx, cy, r, swirl, ribbons[i], energy);

    var spec1 = orbCtx.createRadialGradient(cx - r * 0.34, cy - r * 0.4, r * 0.01, cx - r * 0.3, cy - r * 0.34, r * 0.32);
    spec1.addColorStop(0, rgba(pal.white, light ? 0.62 : 0.86));
    spec1.addColorStop(0.28, rgba(pal.ice, light ? 0.28 : 0.42));
    spec1.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = spec1;
    orbCtx.beginPath();
    orbCtx.arc(cx - r * 0.3, cy - r * 0.34, r * 0.32, 0, Math.PI * 2);
    orbCtx.fill();

    var spec2 = orbCtx.createRadialGradient(cx - r * 0.3, cy + r * 0.34, r * 0.01, cx - r * 0.26, cy + r * 0.3, r * 0.26);
    spec2.addColorStop(0, rgba(pal.white, light ? 0.58 : 0.88));
    spec2.addColorStop(0.38, rgba(pal.iceSoft, light ? 0.2 : 0.32));
    spec2.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = spec2;
    orbCtx.beginPath();
    orbCtx.arc(cx - r * 0.26, cy + r * 0.3, r * 0.26, 0, Math.PI * 2);
    orbCtx.fill();

    var innerFire = orbCtx.createRadialGradient(cx + r * 0.28, cy + r * 0.08, r * 0.02, cx + r * 0.22, cy, r * 0.58);
    innerFire.addColorStop(0, rgba(pal.emberSoft, light ? 0.42 : 0.58));
    innerFire.addColorStop(1, "rgba(0,0,0,0)");
    orbCtx.fillStyle = innerFire;
    orbCtx.fillRect(cx - r, cy - r, r * 2, r * 2);

    orbCtx.restore();

    orbCtx.globalCompositeOperation = "lighter";
    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r - 0.6, 0, Math.PI * 2);
    orbCtx.strokeStyle = pal.rim;
    orbCtx.lineWidth = Math.max(1.2, r * 0.018);
    orbCtx.stroke();

    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r - 0.4, -0.35, 1.35);
    orbCtx.strokeStyle = rgba(pal.ember, light ? 0.55 : 0.78);
    orbCtx.lineWidth = Math.max(1.4, r * 0.028);
    orbCtx.stroke();

    orbCtx.beginPath();
    orbCtx.arc(cx, cy, r - 0.4, 2.3, 4.1);
    orbCtx.strokeStyle = rgba(pal.ice, light ? 0.5 : 0.7);
    orbCtx.lineWidth = Math.max(1.2, r * 0.022);
    orbCtx.stroke();

    orbCtx.globalCompositeOperation = "source-over";
    orbDirty = false;
  }

  function drawFlares(cx, cy, r, t, alpha, energy) {
    if (alpha <= 0.02) return;
    var pal = palette();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.42 + Math.sin(t * 0.25) * 0.03);
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    ctx.globalAlpha = alpha * (0.72 + energy * 0.28);

    var flare = ctx.createLinearGradient(-r * 2.4, 0, r * 2.5, 0);
    flare.addColorStop(0, "rgba(0,0,0,0)");
    flare.addColorStop(0.22, rgba(pal.ice, light ? 0.18 : 0.55));
    flare.addColorStop(0.46, rgba(pal.white, light ? 0.28 : 0.95));
    flare.addColorStop(0.58, rgba(pal.emberSoft, light ? 0.22 : 0.8));
    flare.addColorStop(0.78, rgba(pal.ember, light ? 0.16 : 0.5));
    flare.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = flare;
    ctx.fillRect(-r * 2.4, -r * 0.035, r * 4.9, r * 0.07);

    ctx.globalAlpha = alpha * 0.45;
    ctx.fillRect(-r * 2.1, -r * 0.12, r * 4.2, r * 0.24);

    ctx.rotate(0.18);
    ctx.globalAlpha = alpha * 0.28;
    ctx.fillStyle = rgba(pal.ice, light ? 0.16 : 0.4);
    ctx.fillRect(-r * 1.8, -r * 0.018, r * 3.4, r * 0.036);
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawIntactOrb(cx, cy, scale, alpha) {
    if (alpha <= 0.02) return;
    var size = orbCanvas.width / dpr;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.drawImage(orbCanvas, -size / 2, -size / 2, size, size);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawCracks(cx, cy, scale, fracture) {
    if (fracture <= 0.02) return;
    var pal = palette();
    ctx.save();
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (var i = 0; i < shards.length; i++) {
      var shard = shards[i];
      ctx.beginPath();
      for (var p = 0; p < shard.poly.length; p++) {
        var x = cx + shard.poly[p].x * orbR * scale;
        var y = cy + shard.poly[p].y * orbR * scale;
        if (p === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = pal.crack;
      ctx.globalAlpha = fracture * (0.28 + shard.area * 0.8);
      ctx.lineWidth = 1.1 + fracture * 1.4;
      ctx.stroke();
      ctx.strokeStyle = rgba(pal.emberSoft, 0.7);
      ctx.globalAlpha = fracture * 0.22;
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function drawShards(cx, cy, scale, shatter, fade, t) {
    if (shatter <= 0.001 && fade <= 0) return;
    var pal = palette();
    var size = orbCanvas.width / dpr;
    var i;
    for (i = 0; i < shards.length; i++) {
      var shard = shards[i];
      var local = clamp((shatter - shard.delay) / Math.max(0.001, 1 - shard.delay), 0, 1);
      var fly = easeOutCubic(local);
      var dist = fly * shard.scatter * orbR * 1.22 + fade * shard.scatter * orbR * 0.72;
      var rot = fly * shard.spin + fade * shard.spin * 0.6;
      var shardScale = scale * (1 - fade * 0.62) * shard.depth;
      var alpha = (1 - fade * 0.92) * clamp(shatter * 8, 0, 1);
      if (alpha <= 0.02 || shardScale <= 0.04) continue;

      var sx = cx + shard.cx * orbR * scale + shard.dirX * dist;
      var sy = cy + shard.cy * orbR * scale + shard.dirY * dist + Math.sin(t * 1.4 + i) * fly * 4;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(sx, sy);
      ctx.rotate(rot + shard.tilt * fly);
      ctx.scale(shardScale, shardScale);

      ctx.beginPath();
      for (var p = 0; p < shard.poly.length; p++) {
        var px = (shard.poly[p].x - shard.cx) * orbR;
        var py = (shard.poly[p].y - shard.cy) * orbR;
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.clip();

      ctx.drawImage(
        orbCanvas,
        -size / 2 - shard.cx * orbR,
        -size / 2 - shard.cy * orbR,
        size,
        size
      );

      ctx.restore();

      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.translate(sx, sy);
      ctx.rotate(rot + shard.tilt * fly);
      ctx.scale(shardScale, shardScale);
      ctx.beginPath();
      for (p = 0; p < shard.poly.length; p++) {
        px = (shard.poly[p].x - shard.cx) * orbR;
        py = (shard.poly[p].y - shard.cy) * orbR;
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = pal.crack;
      ctx.lineWidth = 1.05;
      ctx.globalAlpha = alpha * 0.72;
      ctx.globalCompositeOperation = light ? "source-over" : "lighter";
      ctx.stroke();
      ctx.restore();
    }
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
      var y =
        cy +
        Math.sin(angle) * radius * 0.92 +
        Math.sin(t * particle.bob + particle.phase) * (3.5 + particle.depth * 4);
      var twinkle = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * particle.twinkleSpeed + particle.twinkle));
      var alpha = (0.55 + (1 - particle.depth) * 0.42) * twinkle * (1 - fade * 0.85);
      if (p > 0.12) alpha *= 0.72;
      if (alpha <= 0.03) continue;
      var size = particle.size * (width < 720 ? 0.9 : 1);

      if (particle.glow) {
        ctx.beginPath();
        ctx.fillStyle = kindColor(particle.kind, alpha * 0.22);
        ctx.arc(x, y, size * 3.4, 0, Math.PI * 2);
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
      var dist = spark.originR * orbR + travel * orbR * 1.38 + fade * spark.speed * orbR * 0.62;
      var angle = spark.angle + spark.spin * local * 0.35;
      var x = cx + Math.cos(angle) * dist;
      var y = cy + Math.sin(angle) * dist * 0.94 + spark.lift * local * orbR;
      var twinkle = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * spark.twinkleSpeed + spark.twinkle));
      var alpha = twinkle * (1 - fade * 0.9) * clamp(local * 3, 0, 1);
      if (alpha <= 0.03) continue;
      var size = spark.size * (1 + local * 0.15);

      if (spark.trail > 0.55) {
        ctx.beginPath();
        ctx.strokeStyle = kindColor(spark.kind, alpha * 0.35);
        ctx.lineWidth = Math.max(0.6, size * 0.55);
        ctx.moveTo(x, y);
        ctx.lineTo(x - Math.cos(angle) * size * 5.5 * spark.trail, y - Math.sin(angle) * size * 5.5 * spark.trail);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.fillStyle = kindColor(spark.kind, alpha * 0.22);
      ctx.arc(x, y, size * 3.1, 0, Math.PI * 2);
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

    var p = reduceMotion ? 0 : progress;
    var energy = clamp(p / 0.12, 0, 1);
    var fracture = clamp(p / 0.12, 0, 1);
    var shatter = clamp((p - 0.12) / 0.53, 0, 1);
    var fade = clamp((p - 0.65) / 0.35, 0, 1);
    var pose = levitation(t);
    var cx = pose.x;
    var cy = pose.y;
    var scale = pose.scale;

    if (orbDirty || !reduceMotion) renderOrbTexture(t, energy);

    var intact = shatter <= 0 ? 1 : 1 - clamp(shatter / 0.08, 0, 1);
    drawFlares(cx, cy, orbR * scale, t, intact * pose.glow * (1 - fade), energy);
    drawIntactOrb(cx, cy, scale, intact);
    if (intact > 0.05) drawCracks(cx, cy, scale, fracture);
    drawShards(cx, cy, scale, shatter, fade, t);
    drawAmbient(cx, cy, t, p, energy);
    drawSparks(cx, cy, t, p);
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
      draw(0.35);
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
    orbDirty = true;
    draw(elapsed);
  }

  resize();
  stage.classList.add("is-live");
  start();

  window.addEventListener(
    "scroll",
    function () {
      targetProgress = readProgress();
      if (!running) {
        progress = targetProgress;
        setHeroProgress(progress);
        draw(elapsed);
      }
    },
    { passive: true }
  );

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
    var io = new IntersectionObserver(
      function (entries) {
        visible = Boolean(entries[0] && entries[0].isIntersecting);
        if (visible) start();
        else stop();
      },
      { threshold: 0.01 }
    );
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
