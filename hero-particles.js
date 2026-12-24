/* Lucas Melgarejo · lucasmelgarejo.me
   Cluster de partículas del hero: canvas 2D, sin dependencias.
   - Núcleo blanco, halo azul hielo y acentos ámbar en el borde
   - Deriva/giro ambiental; un fotograma estático si hay reduced-motion
   - Paleta adaptada al tema claro (papel cálido)
*/
(function () {
  "use strict";

  var canvas = document.getElementById("hero-canvas");
  var stage = canvas && canvas.parentElement;
  if (!canvas || !stage || !canvas.getContext) return;

  var ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  var reduceMotion = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  var particles = [];
  var width = 0;
  var height = 0;
  var dpr = 1;
  var cx = 0;
  var cy = 0;
  var maxR = 0;
  var raf = 0;
  var running = false;
  var visible = true;
  var last = 0;
  var elapsed = 0;
  var light = false;

  function isLightTheme() {
    return document.documentElement.getAttribute("data-theme") === "light";
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function particleCount() {
    var area = width * height;
    if (width < 720) return Math.round(Math.min(420, Math.max(280, area / 1100)));
    return Math.round(Math.min(820, Math.max(540, area / 1450)));
  }

  function makeParticle() {
    var orbit = Math.pow(Math.random(), 0.58);
    var core = orbit < 0.22;
    var rim = orbit > 0.72;
    return {
      orbit: orbit,
      angle: Math.random() * Math.PI * 2,
      speed: rand(0.045, 0.13) * (core ? 1.15 : rim ? 0.72 : 1),
      stretchX: rand(1.02, 1.22),
      stretchY: rand(0.68, 0.86),
      wobble: rand(-0.16, 0.16),
      phase: Math.random() * Math.PI * 2,
      size: core ? rand(0.85, 1.85) : rim ? rand(0.7, 1.45) : rand(0.75, 1.65),
      glow: (core && Math.random() > 0.45) || Math.random() > 0.88,
      twinkle: Math.random() * Math.PI * 2,
      twinkleSpeed: rand(0.6, 1.6),
      drift: rand(0.4, 1.1)
    };
  }

  function rebuild() {
    var count = particleCount();
    particles = [];
    for (var i = 0; i < count; i++) particles.push(makeParticle());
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
    cx = width * 0.5;
    cy = height * 0.48;
    maxR = Math.min(width, height) * (width < 720 ? 0.34 : 0.3);
    light = isLightTheme();
    if (!particles.length) rebuild();
    draw(elapsed);
  }

  function colorFor(orbit, alpha) {
    if (light) {
      if (orbit < 0.2) return "rgba(23,20,14," + alpha + ")";
      if (orbit < 0.48) return "rgba(31,74,156," + alpha * 0.92 + ")";
      if (orbit < 0.74) return "rgba(58,53,44," + alpha * 0.78 + ")";
      return "rgba(184,58,11," + alpha * 0.82 + ")";
    }
    if (orbit < 0.18) return "rgba(255,255,255," + alpha + ")";
    if (orbit < 0.4) return "rgba(226,236,255," + alpha * 0.92 + ")";
    if (orbit < 0.68) return "rgba(168,198,255," + alpha * 0.78 + ")";
    return "rgba(255,154,86," + alpha * 0.8 + ")";
  }

  function drawCore(t) {
    var pulse = reduceMotion ? 1 : 0.92 + Math.sin(t * 0.55) * 0.08;
    var glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * 1.15);
    if (light) {
      glow.addColorStop(0, "rgba(23,20,14," + 0.16 * pulse + ")");
      glow.addColorStop(0.18, "rgba(31,74,156," + 0.08 * pulse + ")");
      glow.addColorStop(0.55, "rgba(184,58,11," + 0.05 * pulse + ")");
      glow.addColorStop(1, "rgba(242,237,227,0)");
    } else {
      glow.addColorStop(0, "rgba(255,255,255," + 0.12 * pulse + ")");
      glow.addColorStop(0.16, "rgba(186,210,255," + 0.07 * pulse + ")");
      glow.addColorStop(0.52, "rgba(255,140,70," + 0.045 * pulse + ")");
      glow.addColorStop(1, "rgba(5,5,6,0)");
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw(t) {
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = light ? "source-over" : "lighter";
    drawCore(t);

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var spin = reduceMotion ? 0 : t;
      var angle = p.angle + spin * p.speed;
      var breathe = reduceMotion ? 1 : 1 + Math.sin(spin * 0.65 * p.drift + p.phase) * 0.04;
      var radius = p.orbit * maxR * breathe;
      var x = cx + Math.cos(angle) * radius * p.stretchX;
      var y =
        cy +
        Math.sin(angle) * radius * p.stretchY +
        Math.sin(angle * 2 + p.phase) * radius * p.wobble;
      var twinkle = reduceMotion
        ? 0.86
        : 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(spin * p.twinkleSpeed + p.twinkle));
      var alpha = (p.orbit < 0.2 ? 1 : p.orbit > 0.75 ? 0.55 : 0.82) * twinkle;
      var size = p.size * (width < 720 ? 0.92 : 1);

      if (p.glow) {
        ctx.beginPath();
        ctx.fillStyle = colorFor(p.orbit, alpha * 0.18);
        ctx.arc(x, y, size * 3.4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.fillStyle = colorFor(p.orbit, alpha);
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = "source-over";
  }

  function frame(now) {
    if (!running) return;
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    elapsed += dt;
    draw(elapsed);
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (reduceMotion || running || !visible || document.hidden) {
      draw(elapsed);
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

  window.addEventListener("resize", function () {
    rebuild();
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
      { threshold: 0.02 }
    );
    io.observe(stage);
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
