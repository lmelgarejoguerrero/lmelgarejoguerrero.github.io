/* Lucas Melgarejo · lucasmelgarejo.me
   Interacciones mínimas y accesibles, sin dependencias:
   - Tema: oscuro (por defecto) ↔ claro, persistido en localStorage
   - Menú móvil accesible (aria-expanded, foco al abrir y al cerrar, Escape, clic fuera)
   - Barra de progreso de lectura + estado del header
   - Filtro de proyectos por categoría con anuncios ARIA
   - Protección de enlaces placeholder y copiar enlace
   - Galería de proyectos: vista ampliada con <dialog> nativo
   - Animación de entrada y sección activa en la navegación
*/
(function () {
  "use strict";

  var root = document.documentElement;
  root.classList.add("js");
  var isEn = (root.getAttribute("lang") || "").toLowerCase().indexOf("en") === 0;
  var t = isEn
    ? {
        themeToLight: "Light theme. Switch to dark theme.",
        themeToDark: "Dark theme. Switch to light theme.",
        themeLight: "Light theme",
        themeDark: "Dark theme",
        openMenu: "Open menu",
        closeMenu: "Close menu",
        copiedLink: "Link copied",
        copyFailed: "Could not copy",
        copiedEmail: "Copied",
        copyEmail: "Copy email",
        lightbox: "Enlarged image",
        closeImage: "Close image",
        projectsShown: function (n) {
          return n + (n === 1 ? " project shown" : " projects shown");
        }
      }
    : {
        themeToLight: "Tema oscuro. Cambiar a tema claro.",
        themeToDark: "Tema claro. Cambiar a tema oscuro.",
        themeLight: "Tema claro",
        themeDark: "Tema oscuro",
        openMenu: "Abrir menú",
        closeMenu: "Cerrar menú",
        copiedLink: "Enlace copiado",
        copyFailed: "No se pudo copiar",
        copiedEmail: "Copiado",
        copyEmail: "Copiar email",
        lightbox: "Imagen ampliada",
        closeImage: "Cerrar imagen",
        projectsShown: function (n) {
          return n + (n === 1 ? " proyecto mostrado" : " proyectos mostrados");
        }
      };

  var reduceMotion = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  /* ---------- Tema (oscuro por defecto) ---------- */
  var THEME_KEY = "theme";
  var toggle = document.getElementById("theme-toggle");
  var themeStatus = document.getElementById("theme-status");
  var themeMeta = document.querySelector('meta[name="theme-color"]');

  function readTheme() {
    try {
      return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
    } catch (e) {
      return "dark";
    }
  }

  function applyTheme(mode) {
    if (mode === "light") root.setAttribute("data-theme", "light");
    else root.removeAttribute("data-theme");
    if (themeMeta) themeMeta.setAttribute("content", mode === "light" ? "#f2ede3" : "#0a0a0c");
    try {
      if (mode === "light") localStorage.setItem(THEME_KEY, "light");
      else localStorage.removeItem(THEME_KEY);
    } catch (e) {}
  }

  if (toggle) {
    var mode = readTheme();
    var renderTheme = function (announce) {
      toggle.setAttribute("data-mode", mode);
      toggle.setAttribute("aria-label", mode === "dark" ? t.themeToLight : t.themeToDark);
      toggle.title = mode === "dark" ? t.themeDark : t.themeLight;
      if (announce && themeStatus) themeStatus.textContent = mode === "dark" ? t.themeDark : t.themeLight;
    };
    applyTheme(mode);
    renderTheme(false);
    toggle.hidden = false;
    toggle.addEventListener("click", function () {
      mode = mode === "dark" ? "light" : "dark";
      root.classList.add("theme-switching");
      applyTheme(mode);
      renderTheme(true);
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          root.classList.remove("theme-switching");
        });
      });
    });
  }

  /* ---------- Menú móvil ---------- */
  var header = document.querySelector(".site-header");
  var menuToggle = document.getElementById("menu-toggle");
  var siteNav = document.getElementById("site-nav");

  if (header && menuToggle && siteNav) {
    var isMenuOpen = function () {
      return header.classList.contains("is-open");
    };
    var setMenu = function (open, restoreFocus) {
      if (isMenuOpen() === open) return;
      header.classList.toggle("is-open", open);
      menuToggle.setAttribute("aria-expanded", String(open));
      menuToggle.setAttribute("aria-label", open ? t.closeMenu : t.openMenu);
      if (open) {
        // Al abrir, el foco pasa al primer enlace del menú.
        var firstLink = siteNav.querySelector("a[href]");
        if (firstLink) firstLink.focus();
      } else if (restoreFocus) {
        // Al cerrar, el foco vuelve al botón que abrió el menú.
        menuToggle.focus();
      }
    };
    menuToggle.addEventListener("click", function () {
      var open = !isMenuOpen();
      setMenu(open, !open);
    });
    siteNav.addEventListener("click", function (event) {
      if (event.target.closest && event.target.closest("a")) setMenu(false, false);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && isMenuOpen()) {
        setMenu(false, true);
      }
    });
    document.addEventListener("click", function (event) {
      if (!isMenuOpen()) return;
      if (header.contains(event.target)) return;
      // Si el clic afuera no cae en otro control, el foco vuelve al botón del menú.
      var interactive = event.target.closest &&
        event.target.closest('a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])');
      setMenu(false, !interactive);
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 860 && isMenuOpen()) setMenu(false, false);
    });
  }

  /* ---------- Barra de progreso + header con scroll ---------- */
  var progressBar = document.getElementById("scroll-progress");
  var ticking = false;

  function updateScrollUi() {
    ticking = false;
    if (header) header.classList.toggle("is-scrolled", window.scrollY > 24);
    if (progressBar && !reduceMotion) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progressBar.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
    }
  }

  window.addEventListener(
    "scroll",
    function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateScrollUi);
      }
    },
    { passive: true }
  );
  updateScrollUi();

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
        filterStatus.textContent = t.projectsShown(visible);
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
            feedback(t.copiedLink);
          },
          function () {
            feedback(fallbackCopy(url) ? t.copiedLink : t.copyFailed);
          }
        );
      } else {
        feedback(fallbackCopy(url) ? t.copiedLink : t.copyFailed);
      }
    });
  }

  /* ---------- Copiar email ---------- */
  var emailButtons = Array.prototype.slice.call(document.querySelectorAll("[data-copy-email]"));
  emailButtons.forEach(function (btn) {
    var original = btn.textContent.trim() || t.copyEmail;
    var resetTimer = null;
    var status = document.getElementById(btn.getAttribute("aria-describedby") || "") || document.getElementById("copy-status");
    var setFeedback = function (msg, copied) {
      btn.textContent = msg;
      btn.classList.toggle("is-copied", copied);
      if (status) status.textContent = msg;
      if (resetTimer) clearTimeout(resetTimer);
      resetTimer = setTimeout(function () {
        btn.textContent = original;
        btn.classList.remove("is-copied");
      }, 2000);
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
    btn.addEventListener("click", function () {
      var email = btn.getAttribute("data-copy-email") || "lucasmelgarejo1503@gmail.com";
      var done = function (ok) {
        setFeedback(ok ? t.copiedEmail : t.copyFailed, ok);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(email).then(
          function () {
            done(true);
          },
          function () {
            done(fallbackCopy(email));
          }
        );
      } else {
        done(fallbackCopy(email));
      }
    });
  });

  /* ---------- Galería: vista ampliada con <dialog> nativo ---------- */
  var lightboxLinks = Array.prototype.slice.call(document.querySelectorAll("a[data-lightbox]"));
  if (lightboxLinks.length && typeof HTMLDialogElement === "function") {
    var lightbox = document.createElement("dialog");
    lightbox.className = "lightbox";
    lightbox.setAttribute("aria-label", t.lightbox);
    var lightboxImg = document.createElement("img");
    lightboxImg.className = "lightbox-img";
    lightboxImg.decoding = "async";
    var lightboxCap = document.createElement("p");
    lightboxCap.className = "lightbox-caption";
    var lightboxClose = document.createElement("button");
    lightboxClose.type = "button";
    lightboxClose.className = "lightbox-close";
    lightboxClose.setAttribute("aria-label", t.closeImage);
    lightboxClose.innerHTML = '<span aria-hidden="true">×</span>';
    lightbox.appendChild(lightboxImg);
    lightbox.appendChild(lightboxCap);
    lightbox.appendChild(lightboxClose);
    document.body.appendChild(lightbox);
    var lightboxTrigger = null;
    lightboxLinks.forEach(function (link) {
      link.addEventListener("click", function (event) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        var thumb = link.querySelector("img");
        var caption = link.getAttribute("data-caption") || "";
        lightboxTrigger = link;
        lightboxImg.src = link.getAttribute("href");
        lightboxImg.alt = thumb ? thumb.alt : "";
        lightboxCap.textContent = caption;
        lightboxCap.hidden = !caption;
        root.classList.add("lightbox-open");
        lightbox.showModal();
        lightboxClose.focus();
      });
    });
    lightboxClose.addEventListener("click", function () {
      lightbox.close();
    });
    lightbox.addEventListener("click", function (event) {
      if (event.target === lightbox) lightbox.close();
    });
    lightbox.addEventListener("close", function () {
      root.classList.remove("lightbox-open");
      lightboxImg.removeAttribute("src");
      if (lightboxTrigger) lightboxTrigger.focus();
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
      // Lo que ya está en pantalla al cargar entra de inmediato.
      var rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.94) {
        el.classList.add("is-visible");
      } else {
        io.observe(el);
      }
    });
  } else {
    reveals.forEach(function (el) {
      el.classList.add("is-visible");
    });
  }

  /* ---------- Sección activa en la navegación ---------- */
  var navLinks = Array.prototype.slice.call(
    document.querySelectorAll('.site-nav a[href^="#"], .site-nav a[href^="/#"]')
  );
  var homeLinks = navLinks.filter(function (a) {
    return a.getAttribute("href").indexOf("#") !== -1;
  });
  if (homeLinks.length && "IntersectionObserver" in window) {
    var sections = homeLinks
      .map(function (a) {
        var href = a.getAttribute("href");
        var id = "#" + href.split("#")[1];
        return document.querySelector(id);
      })
      .filter(Boolean);
    var navObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          homeLinks.forEach(function (a) {
            if (a.getAttribute("href").split("#")[1] === entry.target.id) {
              if (!a.hasAttribute("aria-current")) a.setAttribute("aria-current", "location");
            } else if (a.getAttribute("aria-current") === "location") {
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
