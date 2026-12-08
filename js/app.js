(function () {
  'use strict';

  var root = document.documentElement;
  var prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isMobileViewport = function () {
    return window.innerWidth < 768;
  };

  // =========================================================================
  // 1. LENIS SMOOTH SCROLL (Single rAF Loop Architecture)
  // =========================================================================
  var lenis = new window.Lenis({
    lerp: 0.085,
    wheelMultiplier: 0.95,
    smoothWheel: true,
    anchors: { offset: -84 },
    autoRaf: false,
    respectReducedMotion: true,
  });
  window.__lenis = lenis;

  // Cached DOM refs (never queried inside rAF/scroll)
  var progressBar = document.getElementById('scroll-progress');
  var scrollReadout = document.getElementById('telemetry-scroll');
  var fpsReadout = document.getElementById('telemetry-fps');
  var marqueeTrack = document.getElementById('marquee-track');
  var parallaxItems = Array.prototype.slice.call(
    document.querySelectorAll('[data-parallax]')
  );

  // Cache section/element bounds on resize only (zero layout thrash in scroll loop)
  var cachedParallax = [];
  function measureParallax() {
    var scrollY = window.scrollY || window.pageYOffset || 0;
    var vh = window.innerHeight || 900;
    cachedParallax = parallaxItems.map(function (el) {
      var rect = el.getBoundingClientRect();
      return {
        el: el,
        speed: parseFloat(el.getAttribute('data-parallax') || '0.06'),
        center: rect.top + scrollY + rect.height * 0.5,
        vh: vh,
      };
    });
  }

  measureParallax();
  if ('ResizeObserver' in window) {
    var ro = new ResizeObserver(measureParallax);
    ro.observe(document.body);
  } else {
    window.addEventListener('resize', measureParallax, { passive: true });
  }

  // Marquee state (velocity-reactive kinetic ticker)
  var marqueeOffset = 0;
  var marqueePaused = false;
  var marqueeWrap = document.getElementById('marquee-wrap');
  if (marqueeWrap) {
    marqueeWrap.addEventListener('mouseenter', function () {
      marqueePaused = true;
    });
    marqueeWrap.addEventListener('mouseleave', function () {
      marqueePaused = false;
    });
  }

  var lastScrollProgress = -1;
  var lastScrollPctText = '';

  lenis.on('scroll', function (e) {
    var prog = e.progress;
    if (progressBar && Math.abs(prog - lastScrollProgress) > 0.0005) {
      lastScrollProgress = prog;
      progressBar.style.transform = 'scaleX(' + prog.toFixed(4) + ')';
    }

    if (scrollReadout) {
      var pct = Math.round(prog * 100) + '%';
      if (pct !== lastScrollPctText) {
        lastScrollPctText = pct;
        scrollReadout.textContent = pct;
      }
    }

    // GPU-only parallax transforms on desktop/tablet; keep mobile rock-steady
    if (!prefersReducedMotion && !isMobileViewport() && cachedParallax.length) {
      var viewCenter = e.scroll + window.innerHeight * 0.5;
      for (var i = 0; i < cachedParallax.length; i++) {
        var item = cachedParallax[i];
        var dist = viewCenter - item.center;
        if (Math.abs(dist) < item.vh * 1.35) {
          var offset = Math.round(dist * item.speed * 10) / 10;
          item.el.style.transform = 'translate3d(0,' + offset + 'px,0)';
        }
      }
    } else if (isMobileViewport() && cachedParallax.length) {
      for (var j = 0; j < cachedParallax.length; j++) {
        cachedParallax[j].el.style.transform = '';
      }
    }
  });

  // =========================================================================
  // 1B. GLOBAL AMBIENT PARTICLE CONSTELLATION (Full-Page Kinetic Backdrop)
  // =========================================================================
  var particleCanvas = document.getElementById('ambient-particles');
  var particleCtx = particleCanvas ? particleCanvas.getContext('2d') : null;
  var particles = [];
  var pointer = { x: -9999, y: -9999, active: false };
  var particleView = { w: 0, h: 0, dpr: 1 };

  function seedParticles() {
    if (!particleCanvas || !particleCtx) return;
    var w = window.innerWidth || 1200;
    var h = window.innerHeight || 800;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    particleView.w = w;
    particleView.h = h;
    particleView.dpr = dpr;

    particleCanvas.width = Math.floor(w * dpr);
    particleCanvas.height = Math.floor(h * dpr);
    particleCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var count = w < 768 ? 24 : 46;
    var palette = [
      'rgba(2, 132, 199, 0.34)',
      'rgba(79, 70, 229, 0.28)',
      'rgba(5, 150, 105, 0.24)',
    ];
    particles = [];
    for (var i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 26,
        vy: -10 - Math.random() * 18,
        r: 1.6 + Math.random() * 2.4,
        color: palette[i % palette.length],
      });
    }
  }

  if (particleCanvas && particleCtx) {
    seedParticles();
    window.addEventListener('resize', seedParticles, { passive: true });
    window.addEventListener(
      'pointermove',
      function (e) {
        pointer.x = e.clientX;
        pointer.y = e.clientY;
        pointer.active = true;
      },
      { passive: true }
    );
    window.addEventListener(
      'pointerleave',
      function () {
        pointer.active = false;
      },
      { passive: true }
    );
  }

  function renderParticles(dt) {
    if (!particleCtx || !particles.length || prefersReducedMotion || currentAtmosphere === 'calm') {
      if (particleCtx && (prefersReducedMotion || currentAtmosphere === 'calm')) {
        particleCtx.clearRect(0, 0, particleView.w, particleView.h);
      }
      return;
    }

    var w = particleView.w;
    var h = particleView.h;
    var scrollShift = Math.max(-160, Math.min(160, (lenis.velocity || 0) * 1.6));
    var linkDist = w < 768 ? 105 : 140;
    var linkDistSq = linkDist * linkDist;

    particleCtx.clearRect(0, 0, w, h);

    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      p.x += p.vx * dt;
      p.y += (p.vy - scrollShift) * dt;

      if (pointer.active) {
        var dxm = p.x - pointer.x;
        var dym = p.y - pointer.y;
        var distSqM = dxm * dxm + dym * dym;
        if (distSqM > 1 && distSqM < 14400) {
          var force = (120 - Math.sqrt(distSqM)) * 0.015;
          p.x += (dxm / Math.sqrt(distSqM)) * force;
          p.y += (dym / Math.sqrt(distSqM)) * force;
        }
      }

      if (p.x < -20) p.x = w + 20;
      else if (p.x > w + 20) p.x = -20;
      if (p.y < -20) p.y = h + 20;
      else if (p.y > h + 20) p.y = -20;

      // Connect nearby particles with delicate sky-blue filaments
      for (var j = i + 1; j < particles.length; j++) {
        var q = particles[j];
        var dx = p.x - q.x;
        var dy = p.y - q.y;
        var d2 = dx * dx + dy * dy;
        if (d2 < linkDistSq) {
          var alpha = (1 - d2 / linkDistSq) * 0.16;
          particleCtx.strokeStyle = 'rgba(2, 132, 199, ' + alpha.toFixed(3) + ')';
          particleCtx.lineWidth = 1;
          particleCtx.beginPath();
          particleCtx.moveTo(p.x, p.y);
          particleCtx.lineTo(q.x, q.y);
          particleCtx.stroke();
        }
      }

      particleCtx.fillStyle = p.color;
      particleCtx.beginPath();
      particleCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      particleCtx.fill();
    }
  }

  // Unified single requestAnimationFrame loop (pauses cleanly when tab is hidden)
  var frameCount = 0;
  var lastFpsUpdate = performance.now();
  var lastRafTime = performance.now();
  var rafHandle = null;

  function raf(time) {
    if (document.hidden) {
      rafHandle = null;
      return;
    }

    // 1. Advance Lenis smooth scroll
    lenis.raf(time);

    // 2. Advance velocity-reactive marquee & global ambient particles
    var dt = Math.min((time - lastRafTime) * 0.001, 0.05);
    lastRafTime = time;

    renderParticles(dt);

    if (marqueeTrack && !marqueePaused && !prefersReducedMotion) {
      var velocityBoost = Math.min(Math.abs(lenis.velocity || 0) * 1.3, 190);
      marqueeOffset -= (40 + velocityBoost) * dt;
      var halfWidth = marqueeTrack.scrollWidth * 0.5;
      if (halfWidth > 0 && Math.abs(marqueeOffset) >= halfWidth) {
        marqueeOffset += halfWidth;
      }
      marqueeTrack.style.transform = 'translate3d(' + marqueeOffset.toFixed(2) + 'px,0,0)';
    }

    // 3. FPS telemetry
    frameCount++;
    if (time - lastFpsUpdate >= 500) {
      if (fpsReadout) {
        var fps = Math.round((frameCount * 1000) / (time - lastFpsUpdate));
        fpsReadout.textContent = fps + ' FPS';
      }
      frameCount = 0;
      lastFpsUpdate = time;
    }

    rafHandle = window.requestAnimationFrame(raf);
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !rafHandle) {
      lastRafTime = performance.now();
      lastFpsUpdate = performance.now();
      frameCount = 0;
      rafHandle = window.requestAnimationFrame(raf);
    }
  });

  rafHandle = window.requestAnimationFrame(raf);

  // =========================================================================
  // 2. BRIGHT-THEME VANTA WEBGL ATMOSPHERE ENGINE
  // =========================================================================
  var vantaInstance = null;
  var vantaContainer = document.getElementById('vanta-hero');
  var atmosphereButtons = Array.prototype.slice.call(
    document.querySelectorAll('[data-atmosphere]')
  );
  // Default to bright sunlit Fog on desktop/mobile (ultra-smooth on mobile WebGL)
  var currentAtmosphere = prefersReducedMotion ? 'calm' : 'fog';

  function destroyVanta() {
    if (vantaInstance && typeof vantaInstance.destroy === 'function') {
      try {
        vantaInstance.destroy();
      } catch (_err) {
        // Ignore cleanup errors on context loss
      }
      vantaInstance = null;
    }
  }

  function initAtmosphere(mode) {
    currentAtmosphere = mode;
    atmosphereButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-atmosphere') === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    destroyVanta();
    if (!vantaContainer || mode === 'calm' || !window.VANTA || !window.THREE) {
      root.setAttribute('data-atmosphere', 'calm');
      return;
    }

    root.setAttribute('data-atmosphere', mode);
    var mobile = isMobileViewport();

    try {
      var common = {
        el: vantaContainer,
        mouseControls: !mobile,
        touchControls: true,
        gyroControls: false,
        minHeight: 200.0,
        minWidth: 200.0,
        scale: 1.0,
        scaleMobile: 2.0,
      };

      if (mode === 'fog' && window.VANTA.FOG) {
        vantaInstance = window.VANTA.FOG(
          Object.assign({}, common, {
            highlightColor: 0x7dd3fc,
            midtoneColor: 0xa5b4fc,
            lowlightColor: 0xe0f2fe,
            baseColor: 0xf8fafc,
            blurFactor: 0.56,
            speed: 1.45,
            zoom: 0.92,
          })
        );
      } else if (mode === 'net' && window.VANTA.NET) {
        vantaInstance = window.VANTA.NET(
          Object.assign({}, common, {
            color: 0x0284c7,
            backgroundColor: 0xf8fafc,
            points: mobile ? 7 : 11,
            maxDistance: mobile ? 18.0 : 21.0,
            spacing: mobile ? 19.0 : 17.0,
            showDots: true,
          })
        );
      } else if (mode === 'birds' && window.VANTA.BIRDS) {
        vantaInstance = window.VANTA.BIRDS(
          Object.assign({}, common, {
            backgroundColor: 0xf8fafc,
            backgroundAlpha: 1.0,
            color1: 0x0284c7,
            color2: 0x4f46e5,
            colorMode: 'lerpGradient',
            quantity: mobile ? 3 : 4,
            birdSize: 1.15,
            wingSpan: 24.0,
            speedLimit: 4.0,
            separation: 28.0,
            alignment: 24.0,
            cohesion: 24.0,
          })
        );
      }
    } catch (_err) {
      root.setAttribute('data-atmosphere', 'calm');
    }
  }

  atmosphereButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var mode = btn.getAttribute('data-atmosphere');
      initAtmosphere(mode);
    });
  });

  initAtmosphere(currentAtmosphere);

  // =========================================================================
  // 3. INTERSECTION REVEALS & ACTIVE NAV SPY
  // =========================================================================
  var revealNodes = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
  if ('IntersectionObserver' in window) {
    var revealObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    revealNodes.forEach(function (el) {
      revealObserver.observe(el);
    });
  } else {
    revealNodes.forEach(function (el) {
      el.classList.add('is-visible');
    });
  }

  var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav-pill__link[data-section]'));
  var sectionEls = navLinks
    .map(function (link) {
      return document.getElementById(link.getAttribute('data-section'));
    })
    .filter(Boolean);

  if ('IntersectionObserver' in window && sectionEls.length) {
    var spyObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            var id = entry.target.id;
            navLinks.forEach(function (link) {
              link.classList.toggle('is-active', link.getAttribute('data-section') === id);
            });
          }
        });
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0 }
    );
    sectionEls.forEach(function (sec) {
      spyObserver.observe(sec);
    });
  }

  // Mobile Menu Drawer (accessible open/close + outside tap close)
  var menuToggle = document.getElementById('mobile-menu-btn');
  var mobileNav = document.getElementById('mobile-nav');
  function closeMobileNav() {
    if (!menuToggle || !mobileNav) return;
    menuToggle.setAttribute('aria-expanded', 'false');
    mobileNav.classList.remove('is-open');
  }
  if (menuToggle && mobileNav) {
    menuToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var expanded = menuToggle.getAttribute('aria-expanded') === 'true';
      menuToggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      mobileNav.classList.toggle('is-open', !expanded);
    });
    mobileNav.querySelectorAll('a, button').forEach(function (el) {
      el.addEventListener('click', closeMobileNav);
    });
    document.addEventListener('click', function (e) {
      if (
        mobileNav.classList.contains('is-open') &&
        !mobileNav.contains(e.target) &&
        e.target !== menuToggle
      ) {
        closeMobileNav();
      }
    });
  }

  // =========================================================================
  // 4. INTERACTIVE SKILLS FILTER MATRIX
  // =========================================================================
  var skillFilterBtns = Array.prototype.slice.call(
    document.querySelectorAll('[data-skill-filter]')
  );
  var skillCards = Array.prototype.slice.call(
    document.querySelectorAll('.skill-chip[data-category]')
  );
  var skillCountEl = document.getElementById('skill-count');

  skillFilterBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var filter = btn.getAttribute('data-skill-filter');
      skillFilterBtns.forEach(function (b) {
        var active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

      var visibleCount = 0;
      skillCards.forEach(function (card) {
        var cat = card.getAttribute('data-category');
        var show = filter === 'all' || cat === filter;
        card.classList.toggle('is-hidden', !show);
        if (show) visibleCount++;
      });

      if (skillCountEl) {
        skillCountEl.textContent = visibleCount + ' capabilities';
      }
    });
  });

  // =========================================================================
  // 5. INTERNSHIP ML PIPELINE STAGE EXPLORER
  // =========================================================================
  var stageTabs = Array.prototype.slice.call(document.querySelectorAll('[data-stage]'));
  var stagePanels = Array.prototype.slice.call(document.querySelectorAll('[data-stage-panel]'));

  stageTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var id = tab.getAttribute('data-stage');
      stageTabs.forEach(function (t) {
        var active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      stagePanels.forEach(function (panel) {
        panel.classList.toggle('is-active', panel.getAttribute('data-stage-panel') === id);
      });
    });
  });

  // =========================================================================
  // 6. PETKART ARCHITECTURE INSPECTOR TABS
  // =========================================================================
  var archTabs = Array.prototype.slice.call(document.querySelectorAll('[data-arch-tab]'));
  var archPanels = Array.prototype.slice.call(document.querySelectorAll('[data-arch-panel]'));

  archTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var id = tab.getAttribute('data-arch-tab');
      archTabs.forEach(function (t) {
        var active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      archPanels.forEach(function (panel) {
        panel.classList.toggle('is-active', panel.getAttribute('data-arch-panel') === id);
      });
    });
  });

  // =========================================================================
  // 7. RESUME PREVIEW MODAL (Mobile-Friendly Formatted View + Desktop PDF)
  // =========================================================================
  var resumeModal = document.getElementById('resume-modal');
  var openResumeBtns = Array.prototype.slice.call(
    document.querySelectorAll('[data-open-resume]')
  );
  var closeResumeBtns = Array.prototype.slice.call(
    document.querySelectorAll('[data-close-resume]')
  );
  var resumeModeBtns = Array.prototype.slice.call(
    document.querySelectorAll('[data-resume-view]')
  );
  var resumeViewPanels = Array.prototype.slice.call(
    document.querySelectorAll('[data-resume-panel]')
  );

  function setResumeView(view) {
    resumeModeBtns.forEach(function (btn) {
      var active = btn.getAttribute('data-resume-view') === view;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    resumeViewPanels.forEach(function (panel) {
      panel.classList.toggle('is-active', panel.getAttribute('data-resume-panel') === view);
    });
  }

  resumeModeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      setResumeView(btn.getAttribute('data-resume-view'));
    });
  });

  function openResumeModal() {
    if (!resumeModal) return;
    // Mobile browsers render formatted HTML reliably; desktop defaults to PDF preview
    var isTouchMobile =
      isMobileViewport() || window.matchMedia('(pointer: coarse)').matches;
    setResumeView(isTouchMobile ? 'formatted' : 'pdf');
    resumeModal.classList.add('is-open');
    resumeModal.setAttribute('aria-hidden', 'false');
    lenis.stop();
  }

  function closeResumeModal() {
    if (!resumeModal) return;
    resumeModal.classList.remove('is-open');
    resumeModal.setAttribute('aria-hidden', 'true');
    lenis.start();
  }

  openResumeBtns.forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      closeMobileNav();
      openResumeModal();
    });
  });

  closeResumeBtns.forEach(function (btn) {
    btn.addEventListener('click', closeResumeModal);
  });

  if (resumeModal) {
    resumeModal.addEventListener('click', function (e) {
      if (e.target === resumeModal) closeResumeModal();
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeMobileNav();
      if (resumeModal && resumeModal.classList.contains('is-open')) {
        closeResumeModal();
      }
    }
  });

  // =========================================================================
  // 8. COPY TO CLIPBOARD TOAST & DIRECT MAILTO COMPOSER
  // =========================================================================
  var toastEl = document.getElementById('toast');
  var toastTimer = null;

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 2600);
  }

  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var value = btn.getAttribute('data-copy');
      var label = btn.getAttribute('data-copy-label') || 'Value';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(
          function () {
            showToast(label + ' copied: ' + value);
          },
          function () {
            showToast(label + ': ' + value);
          }
        );
      } else {
        showToast(label + ': ' + value);
      }
    });
  });

  var contactForm = document.getElementById('contact-form');
  if (contactForm) {
    contactForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = (document.getElementById('msg-name').value || '').trim();
      var senderEmail = (document.getElementById('msg-email').value || '').trim();
      var subject =
        (document.getElementById('msg-subject').value || '').trim() ||
        'Opportunity Inquiry — Chaithra M A';
      var body = (document.getElementById('msg-body').value || '').trim();

      var fullBody =
        (name ? 'From: ' + name + (senderEmail ? ' (' + senderEmail + ')' : '') + '\n\n' : '') +
        body;

      var mailtoUrl =
        'mailto:chaithraamarnaath@gmail.com?subject=' +
        encodeURIComponent(subject) +
        '&body=' +
        encodeURIComponent(fullBody);

      showToast('Opening your email client for chaithraamarnaath@gmail.com');
      window.location.href = mailtoUrl;
    });
  }

  var topBtn = document.getElementById('back-to-top');
  if (topBtn) {
    topBtn.addEventListener('click', function () {
      lenis.scrollTo(0, { duration: 1.1 });
    });
  }
})();
