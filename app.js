/* Lucas Melgarejo · interacciones mínimas y accesibles
   - Toggle de tema: sistema → claro → oscuro (persistido en localStorage)
   - Barra de progreso de lectura (respeta prefers-reduced-motion)
   - Filtro de proyectos por categoría con anuncios ARIA
   - Protección en enlaces placeholder
   - Copiar enlace de la página
   - Animación sutil de entrada y sección activa en la navegación
*/
(function () {
  "use strict";

  var root = document.documentElement;
  root.classList.add("js");

  var reduceMotion = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  /* ---------- Tema ---------- */
  var THEME_KEY = "theme";
  var MODES = ["system", "light", "dark"];
  var LABELS = { system: "Tema: sistema", light: "Tema: claro", dark: "Tema: oscuro" };

  function readTheme() {
    try {
      var t = localStorage.getItem(THEME_KEY);
      return t === "light" || t === "dark" ? t : "system";
    } catch (e) {
      return "system";
    }
  }

  function applyTheme(mode) {
    if (mode === "light" || mode === "dark") {
      root.setAttribute("data-theme", mode);
    } else {
      root.removeAttribute("data-theme");
    }
    try {
      if (mode === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, mode);
    } catch (e) {}
  }

  var toggle = document.getElementById("theme-toggle");
  var themeStatus = document.getElementById("theme-status");
  if (toggle) {
    var mode = readTheme();
    var renderTheme = function (announce) {
      var idx = MODES.indexOf(mode);
      var next = MODES[(idx + 1) % MODES.length];
      toggle.setAttribute("data-mode", mode);
      toggle.setAttribute(
        "aria-label",
        LABELS[mode] + ". Cambiar a " + LABELS[next].replace("Tema: ", "") + "."
      );
      toggle.title = LABELS[mode];
      if (announce && themeStatus) {
        themeStatus.textContent = LABELS[mode];
      }
    };
    applyTheme(mode);
    renderTheme(false);
    toggle.hidden = false;
    toggle.addEventListener("click", function () {
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
      applyTheme(mode);
      renderTheme(true);
    });
  }

  /* ---------- Barra de progreso de lectura ---------- */
  var progressBar = document.getElementById("scroll-progress");
  if (progressBar && !reduceMotion) {
    var ticking = false;
    var updateProgress = function () {
      ticking = false;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progressBar.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
    };
    window.addEventListener(
      "scroll",
      function () {
        if (!ticking) {
          ticking = true;
          window.requestAnimationFrame(updateProgress);
        }
      },
      { passive: true }
    );
    updateProgress();
  }

  /* ---------- Filtro de proyectos ---------- */
  var filters = document.getElementById("project-filters");
  var grid = document.getElementById("project-grid");
  var filterStatus = document.getElementById("filter-status");
  if (filters && grid) {
    var cards = Array.prototype.slice.call(grid.querySelectorAll(".project-card"));
    var buttons = Array.prototype.slice.call(filters.querySelectorAll(".filter"));
    filters.hidden = false;
    filters.addEventListener("click", function (event) {
      var btn = event.target.closest ? event.target.closest(".filter") : null;
      if (!btn) return;
      var value = btn.getAttribute("data-filter") || "all";
      buttons.forEach(function (b) {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      var visible = 0;
      cards.forEach(function (card) {
        var show = value === "all" || card.getAttribute("data-category") === value;
        card.hidden = !show;
        if (show) {
          visible++;
          card.classList.add("is-visible");
        }
      });
      if (filterStatus) {
        filterStatus.textContent =
          visible + (visible === 1 ? " proyecto mostrado" : " proyectos mostrados");
      }
    });
  }

  /* ---------- Guard en placeholders ---------- */
  var placeholders = document.querySelectorAll("a[data-placeholder]");
  Array.prototype.forEach.call(placeholders, function (a) {
    a.addEventListener("click", function (event) {
      event.preventDefault();
    });
  });

  /* ---------- Copiar enlace ---------- */
  var copyBtn = document.getElementById("copy-link");
  var copyStatus = document.getElementById("copy-status");
  if (copyBtn) {
    var original = copyBtn.textContent.trim();
    var resetTimer = null;
    var feedback = function (msg) {
      copyBtn.textContent = msg;
      copyBtn.classList.toggle("is-copied", msg !== original);
      if (copyStatus) copyStatus.textContent = msg;
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(function () {
        copyBtn.textContent = original;
        copyBtn.classList.remove("is-copied");
      }, 2200);
    };
    var fallbackCopy = function (text) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      document.body.removeChild(ta);
      return ok;
    };
    copyBtn.hidden = false;
    copyBtn.addEventListener("click", function () {
      var url = window.location.href.split("#")[0];
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(
          function () {
            feedback("Enlace copiado");
          },
          function () {
            feedback(fallbackCopy(url) ? "Enlace copiado" : "No se pudo copiar");
          }
        );
      } else {
        feedback(fallbackCopy(url) ? "Enlace copiado" : "No se pudo copiar");
      }
    });
  }

  /* ---------- Animación de entrada ---------- */
  var reveals = Array.prototype.slice.call(document.querySelectorAll(".reveal"));
  if (!reduceMotion && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 }
    );
    reveals.forEach(function (el) {
      io.observe(el);
    });
  } else {
    reveals.forEach(function (el) {
      el.classList.add("is-visible");
    });
  }

  /* ---------- Sección activa en la navegación ---------- */
  var navLinks = Array.prototype.slice.call(
    document.querySelectorAll('.site-nav a[href^="#"]')
  );
  if (navLinks.length && "IntersectionObserver" in window) {
    var sections = navLinks
      .map(function (a) {
        return document.querySelector(a.getAttribute("href"));
      })
      .filter(Boolean);
    var navObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          navLinks.forEach(function (a) {
            if (a.getAttribute("href") === "#" + entry.target.id) {
              a.setAttribute("aria-current", "location");
            } else {
              a.removeAttribute("aria-current");
            }
          });
        });
      },
      { rootMargin: "-35% 0px -55% 0px" }
    );
    sections.forEach(function (s) {
      navObserver.observe(s);
    });
  }

  /* ---------- Año ---------- */
  var year = document.getElementById("year");
  if (year) year.textContent = String(new Date().getFullYear());
})();
