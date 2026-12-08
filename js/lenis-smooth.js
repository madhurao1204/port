/**
 * Standalone Lenis-architecture Smooth Scroll Engine
 * Zero external dependencies — self-contained for static deployment.
 * Implements exponential frame-rate-independent damping, smooth anchor scrolling,
 * reduced-motion respect, nested-scroll prevention, and single-rAF sync.
 */
(function (global) {
  'use strict';

  var EPSILON = 0.05;
  var LINE_HEIGHT = 100 / 6;

  function clamp(min, input, max) {
    return Math.max(min, Math.min(input, max));
  }

  function lerp(x, y, t) {
    return (1 - t) * x + t * y;
  }

  function damp(x, y, lambda, deltaTime) {
    return lerp(x, y, 1 - Math.exp(-lambda * deltaTime));
  }

  function defaultEasing(t) {
    return Math.min(1, 1.001 - Math.pow(2, -10 * t));
  }

  function Emitter() {
    this.events = {};
  }
  Emitter.prototype.on = function (event, cb) {
    if (!this.events[event]) this.events[event] = [];
    this.events[event].push(cb);
    var self = this;
    return function () {
      self.off(event, cb);
    };
  };
  Emitter.prototype.off = function (event, cb) {
    if (!this.events[event]) return;
    this.events[event] = this.events[event].filter(function (fn) {
      return fn !== cb;
    });
  };
  Emitter.prototype.emit = function (event) {
    var args = Array.prototype.slice.call(arguments, 1);
    var list = this.events[event] || [];
    for (var i = 0; i < list.length; i++) {
      list[i].apply(null, args);
    }
  };
  Emitter.prototype.destroy = function () {
    this.events = {};
  };

  function Animate() {
    this.isRunning = false;
    this.value = 0;
    this.from = 0;
    this.to = 0;
    this.currentTime = 0;
    this.lerp = undefined;
    this.duration = undefined;
    this.easing = undefined;
    this.onUpdate = undefined;
  }
  Animate.prototype.stop = function () {
    this.isRunning = false;
  };
  Animate.prototype.fromTo = function (from, to, opts) {
    this.from = this.value = from;
    this.to = to;
    this.lerp = opts.lerp;
    this.duration = opts.duration;
    this.easing = opts.easing;
    this.currentTime = 0;
    this.isRunning = true;
    if (opts.onStart) opts.onStart();
    this.onUpdate = opts.onUpdate;
  };
  Animate.prototype.advance = function (deltaTime) {
    if (!this.isRunning) return;
    var completed = false;
    if (this.duration && this.easing) {
      this.currentTime += deltaTime;
      var linear = clamp(0, this.currentTime / this.duration, 1);
      completed = linear >= 1;
      var eased = completed ? 1 : this.easing(linear);
      this.value = this.from + (this.to - this.from) * eased;
    } else if (this.lerp) {
      this.value = damp(this.value, this.to, this.lerp * 60, deltaTime);
      if (Math.abs(this.to - this.value) < EPSILON) {
        this.value = this.to;
        completed = true;
      }
    } else {
      this.value = this.to;
      completed = true;
    }
    if (completed) {
      this.stop();
    }
    if (this.onUpdate) {
      this.onUpdate(this.value, completed);
    }
  };

  function isPreventedByAncestor(target) {
    var node = target;
    while (node && node !== document.documentElement) {
      if (node.nodeType === 1) {
        if (
          node.hasAttribute('data-lenis-prevent') ||
          node.hasAttribute('data-lenis-prevent-wheel')
        ) {
          return true;
        }
        var style = global.getComputedStyle(node);
        var overflowY = style.overflowY;
        if (
          (overflowY === 'auto' || overflowY === 'scroll') &&
          node.scrollHeight > node.clientHeight + 1
        ) {
          return true;
        }
      }
      node = node.parentNode;
    }
    return false;
  }

  function LenisSmooth(options) {
    options = options || {};
    this.options = {
      lerp: options.lerp !== undefined ? options.lerp : 0.09,
      duration: options.duration,
      easing: options.easing || defaultEasing,
      wheelMultiplier: options.wheelMultiplier !== undefined ? options.wheelMultiplier : 1,
      touchMultiplier: options.touchMultiplier !== undefined ? options.touchMultiplier : 1,
      smoothWheel: options.smoothWheel !== undefined ? options.smoothWheel : true,
      anchors: options.anchors !== undefined ? options.anchors : true,
      autoRaf: options.autoRaf !== undefined ? options.autoRaf : false,
      respectReducedMotion:
        options.respectReducedMotion !== undefined ? options.respectReducedMotion : true,
    };

    this.rootElement = document.documentElement;
    this.reducedMotionMQ = global.matchMedia('(prefers-reduced-motion: reduce)');
    this.animate = new Animate();
    this.emitter = new Emitter();
    this.time = 0;
    this.velocity = 0;
    this.lastVelocity = 0;
    this.direction = 0;
    this.isScrolling = false;
    this._isStopped = false;
    this._isLocked = false;
    this._preventNextNativeScroll = false;
    this._rafId = null;

    var initialY = global.scrollY || global.pageYOffset || 0;
    this.targetScroll = initialY;
    this.animatedScroll = initialY;

    this._bindEvents();
    this._updateClasses();

    if (this.options.autoRaf) {
      var self = this;
      var loop = function (t) {
        self.raf(t);
        self._rafId = global.requestAnimationFrame(loop);
      };
      this._rafId = global.requestAnimationFrame(loop);
    }
  }

  Object.defineProperty(LenisSmooth.prototype, 'prefersReducedMotion', {
    get: function () {
      return this.reducedMotionMQ.matches;
    },
  });

  Object.defineProperty(LenisSmooth.prototype, 'isSmooth', {
    get: function () {
      if (this.options.respectReducedMotion && this.prefersReducedMotion) {
        return false;
      }
      return this.options.smoothWheel;
    },
  });

  Object.defineProperty(LenisSmooth.prototype, 'limit', {
    get: function () {
      return Math.max(
        0,
        Math.max(document.body.scrollHeight, this.rootElement.scrollHeight) -
          global.innerHeight
      );
    },
  });

  Object.defineProperty(LenisSmooth.prototype, 'scroll', {
    get: function () {
      return this.animatedScroll;
    },
  });

  Object.defineProperty(LenisSmooth.prototype, 'progress', {
    get: function () {
      return this.limit === 0 ? 0 : clamp(0, this.scroll / this.limit, 1);
    },
  });

  LenisSmooth.prototype._updateClasses = function () {
    this.rootElement.classList.add('lenis');
    this.rootElement.classList.toggle('lenis-smooth', this.isSmooth);
    this.rootElement.classList.toggle('lenis-stopped', this._isStopped);
    this.rootElement.classList.toggle('lenis-scrolling', Boolean(this.isScrolling));
  };

  LenisSmooth.prototype._setScroll = function (y) {
    this._preventNextNativeScroll = true;
    global.scrollTo({ top: y, behavior: 'instant' });
  };

  LenisSmooth.prototype._emitScroll = function () {
    this.emitter.emit('scroll', {
      scroll: this.scroll,
      limit: this.limit,
      velocity: this.velocity,
      direction: this.direction,
      progress: this.progress,
      isScrolling: this.isScrolling,
    });
  };

  LenisSmooth.prototype._bindEvents = function () {
    var self = this;

    this._onWheel = function (event) {
      if (self._isStopped || self._isLocked) {
        if (self._isStopped) event.preventDefault();
        return;
      }
      if (!self.isSmooth) return;
      if (event.ctrlKey) return;
      if (isPreventedByAncestor(event.target)) return;

      var deltaY = event.deltaY;
      if (event.deltaMode === 1) deltaY *= LINE_HEIGHT;
      else if (event.deltaMode === 2) deltaY *= global.innerHeight;
      deltaY *= self.options.wheelMultiplier;

      if (deltaY === 0) return;

      // Keep horizontal-only gestures free
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY) && Math.abs(deltaY) < 2) {
        return;
      }

      event.preventDefault();

      var nextTarget = clamp(0, self.targetScroll + deltaY, self.limit);
      if (nextTarget === self.targetScroll && nextTarget === self.animatedScroll) {
        return;
      }

      self.targetScroll = nextTarget;
      self.isScrolling = 'smooth';
      self._updateClasses();

      self.animate.fromTo(self.animatedScroll, self.targetScroll, {
        lerp: self.options.lerp,
        duration: self.options.duration,
        easing: self.options.easing,
        onUpdate: function (value, completed) {
          self.lastVelocity = self.velocity;
          self.velocity = value - self.animatedScroll;
          self.direction = self.velocity > 0 ? 1 : self.velocity < 0 ? -1 : 0;
          self.animatedScroll = value;
          self._setScroll(value);
          self._emitScroll();

          if (completed) {
            self.velocity = 0;
            self.isScrolling = false;
            self._updateClasses();
            self._emitScroll();
          }
        },
      });
    };

    this._onNativeScroll = function () {
      if (self._preventNextNativeScroll) {
        self._preventNextNativeScroll = false;
        return;
      }
      var y = global.scrollY || global.pageYOffset || 0;
      if (!self.animate.isRunning || self.isScrolling !== 'smooth') {
        var prev = self.animatedScroll;
        self.animatedScroll = y;
        self.targetScroll = y;
        self.velocity = y - prev;
        self.direction = self.velocity > 0 ? 1 : self.velocity < 0 ? -1 : 0;
        self._emitScroll();
      }
    };

    this._onClick = function (event) {
      if (!self.options.anchors) return;
      var link = event.target.closest ? event.target.closest('a[href^="#"]') : null;
      if (!link) return;
      var hash = link.getAttribute('href');
      if (!hash || hash === '#') return;
      var targetEl = document.querySelector(hash);
      if (!targetEl) return;
      event.preventDefault();
      var offset =
        typeof self.options.anchors === 'object' && self.options.anchors.offset
          ? self.options.anchors.offset
          : 0;
      self.scrollTo(targetEl, { offset: offset });
    };

    this._onResize = function () {
      self.targetScroll = clamp(0, self.targetScroll, self.limit);
      self.animatedScroll = clamp(0, self.animatedScroll, self.limit);
    };

    global.addEventListener('wheel', this._onWheel, { passive: false });
    global.addEventListener('scroll', this._onNativeScroll, { passive: true });
    document.addEventListener('click', this._onClick);
    global.addEventListener('resize', this._onResize, { passive: true });
  };

  LenisSmooth.prototype.raf = function (time) {
    var deltaTime = (time - (this.time || time)) * 0.001;
    this.time = time;
    // Cap dt so tab switches never jump
    deltaTime = Math.min(deltaTime, 0.1);
    this.animate.advance(deltaTime);
  };

  LenisSmooth.prototype.on = function (event, cb) {
    return this.emitter.on(event, cb);
  };

  LenisSmooth.prototype.off = function (event, cb) {
    return this.emitter.off(event, cb);
  };

  LenisSmooth.prototype.stop = function () {
    this._isStopped = true;
    this.animate.stop();
    this.velocity = 0;
    this.isScrolling = false;
    this._updateClasses();
  };

  LenisSmooth.prototype.start = function () {
    this._isStopped = false;
    this.targetScroll = this.animatedScroll = global.scrollY || global.pageYOffset || 0;
    this._updateClasses();
  };

  LenisSmooth.prototype.scrollTo = function (target, opts) {
    opts = opts || {};
    if (this._isStopped && !opts.force) return;

    var targetY = 0;
    if (typeof target === 'number') {
      targetY = target;
    } else if (target === 'top' || target === 'start') {
      targetY = 0;
    } else if (target === 'bottom' || target === 'end') {
      targetY = this.limit;
    } else {
      var el = typeof target === 'string' ? document.querySelector(target) : target;
      if (!el) return;
      var rect = el.getBoundingClientRect();
      targetY = rect.top + (global.scrollY || global.pageYOffset || 0);
      var scrollPad = parseFloat(
        global.getComputedStyle(this.rootElement).scrollPaddingTop || '0'
      );
      if (!isNaN(scrollPad) && opts.offset === undefined) {
        targetY -= scrollPad;
      }
    }

    targetY += opts.offset || 0;
    targetY = clamp(0, targetY, this.limit);

    if (opts.immediate || (this.options.respectReducedMotion && this.prefersReducedMotion)) {
      this.animate.stop();
      this.targetScroll = targetY;
      this.animatedScroll = targetY;
      this.velocity = 0;
      this.isScrolling = false;
      this._setScroll(targetY);
      this._updateClasses();
      this._emitScroll();
      if (opts.onComplete) opts.onComplete();
      return;
    }

    var self = this;
    this.targetScroll = targetY;
    this.isScrolling = 'smooth';
    this._isLocked = Boolean(opts.lock);
    this._updateClasses();

    this.animate.fromTo(this.animatedScroll, targetY, {
      duration: opts.duration !== undefined ? opts.duration : 1.05,
      easing: opts.easing || defaultEasing,
      onUpdate: function (value, completed) {
        self.velocity = value - self.animatedScroll;
        self.direction = self.velocity > 0 ? 1 : self.velocity < 0 ? -1 : 0;
        self.animatedScroll = value;
        self._setScroll(value);
        self._emitScroll();

        if (completed) {
          self.velocity = 0;
          self.isScrolling = false;
          self._isLocked = false;
          self._updateClasses();
          self._emitScroll();
          if (opts.onComplete) opts.onComplete();
        }
      },
    });
  };

  LenisSmooth.prototype.destroy = function () {
    if (this._rafId) global.cancelAnimationFrame(this._rafId);
    global.removeEventListener('wheel', this._onWheel);
    global.removeEventListener('scroll', this._onNativeScroll);
    document.removeEventListener('click', this._onClick);
    global.removeEventListener('resize', this._onResize);
    this.emitter.destroy();
    this.rootElement.classList.remove('lenis', 'lenis-smooth', 'lenis-stopped', 'lenis-scrolling');
  };

  global.Lenis = LenisSmooth;
})(window);
