/* Lucas Melgarejo · lucasmelgarejo.me
   Orbe del hero que se desarma en partículas al scrollear.
   Canvas 2D, sin dependencias. El progreso sale del track sticky del hero
   y se revierte al subir. Reduced-motion deja el orbe estático.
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

  var particles = [];
  var width = 0;
  var height = 0;
  var dpr = 1;
  var cx = 0;
  var cy = 0;
  var orbR = 0;
  var raf = 0;
  var running = false;
  var visible = true;
  var last = 0;
  var elapsed = 0;
  var light = false;
  var targetProgress = 0;
  var progress = 0;

  function isLightTheme() {
    return document.documentElement.getAttribute("data-theme") === "light";
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function particleCount() {
    if (width < 720) return 420;
    return 780;
  }

  function colorFor(kind, alpha) {
    if (light) {
      if (kind === "core") return "rgba(23,20,14," + alpha + ")";
      if (kind === "ice") return "rgba(31,74,156," + alpha * 0.92 + ")";
      if (kind === "mid") return "rgba(58,53,44," + alpha * 0.8 + ")";
      return "rgba(184,58,11," + alpha * 0.86 + ")";
    }
    if (kind === "core") return "rgba(255,255,255," + alpha + ")";
    if (kind === "ice") return "rgba(186,210,255," + alpha * 0.94 + ")";
    if (kind === "mid") return "rgba(168,198,255," + alpha * 0.8 + ")";
    return "rgba(255,154,86," + alpha * 0.86 + ")";
  }

  function kindFor(angle, radius) {
    var deg = ((angle * 180) / Math.PI + 360) % 360;
    if (radius < 0.28) return "core";
    if (deg > 190 && deg < 300) return "ice";
    if (deg > 20 && deg < 140) return "ember";
    return Math.random() > 0.55 ? "mid" : radius > 0.78 ? "ice" : "core";
  }

  function makeParticle() {
    var rim = Math.random() > 0.38;
    var radius = rim ? rand(0.78, 1.02) : Math.sqrt(Math.random()) * 0.9;
    var angle = Math.random() * Math.PI * 2;
    return {
      radius: radius,
      angle: angle,
      kind: kindFor(angle, radius),
      delay: rim ? rand(0, 0.1) : rand(0.08, 0.26),
      scatter: rand(0.38, 1.28),
      spin: rand(-0.55, 0.55),
      drift: rand(0.35, 1.15),
      phase: Math.random() * Math.PI * 2,
      size: radius < 0.28 ? rand(0.9, 1.9) : rim ? rand(0.7, 1.5) : rand(0.75, 1.7),
      glow: radius < 0.3 || Math.random() > 0.86,
      twinkle: Math.random() * Math.PI * 2,
      twinkleSpeed: rand(0.7, 1.7)
    };
  }

  function rebuild() {
    var count = particleCount();
    particles = [];
    for (var i = 0; i < count; i++) particles.push(makeParticle());
  }

  function readOrbMetrics() {
    var rect = (orb || stage).getBoundingClientRect();
    var stageRect = stage.getBoundingClientRect();
    cx = rect.left - stageRect.left + rect.width / 2;
    cy = rect.top - stageRect.top + rect.height / 2;
    orbR = Math.max(48, rect.width / 2);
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
    if (!particles.length) rebuild();
    readOrbMetrics();
    targetProgress = readProgress();
    progress = targetProgress;
    setHeroProgress(progress);
    draw(elapsed);
  }

  function drawOrbGhost(p) {
    var dissolve = clamp((p - 0.08) / 0.34, 0, 1);
    if (dissolve <= 0.02) return;
    var alpha = (1 - dissolve) * 0.42;
    if (alpha <= 0.01) return;
    var glow = ctx.createRadialGradient(cx - orbR * 0.18, cy - orbR * 0.22, orbR * 0.08, cx, cy, orbR);
    if (light) {
      glow.addColorStop(0, "rgba(248,243,234," + alpha + ")");
      glow.addColorStop(0.55, "rgba(220,207,187," + alpha * 0.7 + ")");
      glow.addColorStop(1, "rgba(196,177,153,0)");
    } else {
      glow.addColorStop(0, "rgba(24,32,49," + alpha + ")");
      glow.addColorStop(0.55, "rgba(8,10,16," + alpha * 0.8 + ")");
      glow.addColorStop(1, "rgba(2,2,3,0)");
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, orbR * (1 + dissolve * 0.04), 0, Math.PI * 2);
    ctx.fill();
  }

  function draw(t) {
    ctx.clearRect(0, 0, width, height);
    if (reduceMotion) return;

    var p = progress;
    var energize = clamp(p / 0.15, 0, 1);
    var shatter = clamp((p - 0.15) / 0.55, 0, 1);
    var fade = clamp((p - 0.7) / 0.3, 0, 1);
    var idle = 1 + Math.sin(t * 0.7) * 0.012;

    drawOrbGhost(p);

    ctx.globalCompositeOperation = light ? "source-over" : "lighter";

    for (var i = 0; i < particles.length; i++) {
      var particle = particles[i];
      var local = clamp((p - particle.delay) / Math.max(0.001, 1 - particle.delay), 0, 1);
      var peel = easeOutCubic(clamp((local - 0.02) / 0.2, 0, 1)) * (0.12 + energize * 0.2);
      var burst = easeInOut(shatter) * particle.scatter;
      var spread = peel + burst * 0.82 + fade * particle.scatter * 0.7;
      var angle = particle.angle + Math.sin(t * 0.35 * particle.drift + particle.phase) * 0.03;
      var radius = particle.radius * orbR * idle;
      var homeX = cx + Math.cos(angle) * radius;
      var homeY = cy + Math.sin(angle) * radius;
      var x = homeX + Math.cos(angle + particle.spin) * spread * orbR * 1.22;
      var y =
        homeY +
        Math.sin(angle + particle.spin) * spread * orbR * 1.08 +
        Math.sin(t * particle.drift + particle.phase) * (2.2 + spread * 7);
      var appear = clamp((p - particle.delay * 0.28) / 0.1, 0, 1);
      if (p < 0.015) appear = particle.radius > 0.88 ? 0.28 + energize * 0.22 : 0;
      var twinkle = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(t * particle.twinkleSpeed + particle.twinkle));
      var alpha = appear * twinkle * (1 - fade * 0.92);
      if (alpha <= 0.02) continue;
      var size = particle.size * (width < 720 ? 0.92 : 1) * (1 + shatter * 0.15);

      if (particle.glow) {
        ctx.beginPath();
        ctx.fillStyle = colorFor(particle.kind, alpha * 0.2);
        ctx.arc(x, y, size * 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.beginPath();
      ctx.fillStyle = colorFor(particle.kind, alpha);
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
    targetProgress = readProgress();
    progress += (targetProgress - progress) * Math.min(1, dt * 10);
    if (Math.abs(targetProgress - progress) < 0.0008) progress = targetProgress;
    setHeroProgress(progress);
    readOrbMetrics();
    draw(elapsed);
    raf = window.requestAnimationFrame(frame);
  }

  function start() {
    if (reduceMotion || running || !visible || document.hidden) {
      targetProgress = readProgress();
      progress = targetProgress;
      setHeroProgress(progress);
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
