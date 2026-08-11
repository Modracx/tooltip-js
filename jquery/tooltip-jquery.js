/*!
 * jQuery tooltip — tooltips and popovers
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 *
 * Standalone script-tag build. Registers $.fn.Tooltip.
 * GENERATED FROM tooltip-js/src BY build.mjs — DO NOT EDIT BY HAND.
 */
(function ($) {
  /* ---------------------------------------------------------------- *
   * core.js
   * ---------------------------------------------------------------- */

  /** Teardown handle stashed on the trigger element. */
  const TOOLTIP_KEY = Symbol.for("tooltip-js.tooltip");

  function createElement(tag, style = {}) {
    const el = document.createElement(tag);
    Object.assign(el.style, style);
    return el;
  }

  function clamp(value, min, max) {
    // A viewport narrower than the tooltip inverts the bounds; keeping `min`
    // authoritative pins it to the left edge rather than flinging it right.
    return Math.min(Math.max(value, min), Math.max(min, max));
  }

  let counter = 0;
  /** Stable unique id, for wiring aria-describedby. */
  function uniqueId(prefix) {
    counter += 1;
    return `${prefix}-${counter}`;
  }

  const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

  function prefersReducedMotion() {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(REDUCED_MOTION_QUERY).matches;
  }

  /** The smallest event emitter that does the job. */
  function createEmitter() {
    const handlers = Object.create(null);
    return {
      on(name, fn) {
        (handlers[name] || (handlers[name] = [])).push(fn);
        return function off() {
          const list = handlers[name];
          if (!list) return;
          const i = list.indexOf(fn);
          if (i !== -1) list.splice(i, 1);
        };
      },
      emit(name, payload) {
        const list = handlers[name];
        if (!list) return;
        list.slice().forEach((fn) => fn(payload));
      },
      clear() {
        Object.keys(handlers).forEach((k) => delete handlers[k]);
      },
    };
  }

  /**
   * Every scrollable ancestor of `el`, plus the window. A tooltip pinned to a
   * trigger inside a scrolling panel has to follow that panel, not just the page.
   */
  function scrollParents(el) {
    const out = [];
    let node = el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      if (/auto|scroll|overlay|hidden/.test(cs.overflow + cs.overflowY + cs.overflowX)) {
        out.push(node);
      }
      node = node.parentElement;
    }
    out.push(window);
    return out;
  }

  /** Run and drop the teardown stored under `key`, if any. */
  function teardown(el, key) {
    if (el && el[key]) {
      el[key]();
      delete el[key];
    }
  }

  /* ---------------------------------------------------------------- *
   * position.js
   * ---------------------------------------------------------------- */

  const SIDES = ["top", "bottom", "left", "right"];
  const ALIGNMENTS = ["start", "center", "end"];

  /** "top-start" -> { side: "top", align: "start" } */
  function parsePlacement(placement) {
    const [side, align = "center"] = String(placement).split("-");
    if (SIDES.indexOf(side) === -1) {
      throw new TypeError(
        `tooltip-js: placement side must be one of ${SIDES.join(", ")}, got "${side}"`
      );
    }
    if (ALIGNMENTS.indexOf(align) === -1) {
      throw new TypeError(
        `tooltip-js: placement alignment must be one of ${ALIGNMENTS.join(", ")}, got "${align}"`
      );
    }
    return { side, align };
  }

  const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };

  function isVertical(side) {
    return side === "top" || side === "bottom";
  }

  /** Where the tooltip sits for a given side/alignment, before any correction. */
  function rawCoords(anchor, tip, side, align, offset) {
    let x;
    let y;

    if (isVertical(side)) {
      y = side === "top" ? anchor.top - tip.height - offset : anchor.bottom + offset;
      if (align === "start") x = anchor.left;
      else if (align === "end") x = anchor.right - tip.width;
      else x = anchor.left + (anchor.width - tip.width) / 2;
    } else {
      x = side === "left" ? anchor.left - tip.width - offset : anchor.right + offset;
      if (align === "start") y = anchor.top;
      else if (align === "end") y = anchor.bottom - tip.height;
      else y = anchor.top + (anchor.height - tip.height) / 2;
    }

    return { x, y };
  }

  /** How far a box at (x, y) overflows the viewport box, per edge. */
  function overflowOf(x, y, tip, bounds) {
    return {
      top: bounds.top - y,
      bottom: y + tip.height - bounds.bottom,
      left: bounds.left - x,
      right: x + tip.width - bounds.right,
    };
  }

  /**
   * Work out where to put `tip` relative to `anchor`.
   *
   * Order matters: flip to the opposite side first if the preferred one does not
   * fit, then shift along the cross axis to stay on screen, then place the arrow
   * against the anchor's centre — which may no longer be the tooltip's centre
   * once shifting has moved it.
   */
  function computePosition(anchor, tip, options) {
    const {
      placement = "top",
      offset = 8,
      padding = 8,
      flip = true,
      shift = true,
      arrowSize = 0,
      boundary = null,
    } = options || {};

    const requested = parsePlacement(placement);
    const view = boundary || {
      top: 0,
      left: 0,
      right: window.innerWidth,
      bottom: window.innerHeight,
    };
    const bounds = {
      top: view.top + padding,
      left: view.left + padding,
      right: view.right - padding,
      bottom: view.bottom - padding,
    };

    let side = requested.side;
    let align = requested.align;
    const gap = offset + arrowSize;

    let { x, y } = rawCoords(anchor, tip, side, align, gap);

    if (flip) {
      const over = overflowOf(x, y, tip, bounds);
      if (over[side] > 0) {
        // Only flip if the opposite side is genuinely roomier — otherwise a
        // tooltip taller than the viewport would flap between the two.
        const alt = OPPOSITE[side];
        const altCoords = rawCoords(anchor, tip, alt, align, gap);
        const altOver = overflowOf(altCoords.x, altCoords.y, tip, bounds)[alt];
        if (altOver < over[side]) {
          side = alt;
          x = altCoords.x;
          y = altCoords.y;
        }
      }
    }

    if (shift) {
      if (isVertical(side)) x = clamp(x, bounds.left, bounds.right - tip.width);
      else y = clamp(y, bounds.top, bounds.bottom - tip.height);
    }

    // The arrow tracks the anchor's centre, clamped so it stays on the tooltip's
    // edge and does not poke past the rounded corners.
    let arrow = null;
    if (arrowSize) {
      const half = arrowSize / 2;
      const inset = arrowSize + 2;
      if (isVertical(side)) {
        const centre = anchor.left + anchor.width / 2 - x;
        arrow = {
          axis: "x",
          offset: clamp(centre - half, inset, Math.max(inset, tip.width - inset - arrowSize)),
        };
      } else {
        const centre = anchor.top + anchor.height / 2 - y;
        arrow = {
          axis: "y",
          offset: clamp(centre - half, inset, Math.max(inset, tip.height - inset - arrowSize)),
        };
      }
    }

    return {
      x: Math.round(x),
      y: Math.round(y),
      side,
      align,
      /** True when the tooltip ended up somewhere other than requested. */
      flipped: side !== requested.side,
      arrow,
    };
  }

  /**
   * Is the anchor still visible inside its scroll container? A tooltip left
   * floating over a trigger that has scrolled out of a panel looks like a bug.
   */
  function anchorIsVisible(anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    return (
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth
    );
  }

  /* ---------------------------------------------------------------- *
   * tooltip.js
   * ---------------------------------------------------------------- */

  const tooltipDefaults = {
    /** Text, HTML, an Element, or a function given the trigger. */
    content: null,
    /** Treat string content as HTML rather than text. */
    html: false,
    /** "top" | "bottom" | "left" | "right", optionally "-start" / "-end". */
    placement: "top",
    /** Px between the trigger and the tooltip, arrow included. */
    offset: 8,
    /** Keep at least this far from the viewport edge, in px. */
    padding: 8,
    /** Flip to the opposite side when the preferred one does not fit. */
    flip: true,
    /** Slide along the cross axis to stay on screen. */
    shift: true,
    /** Draw an arrow pointing at the trigger. `0` removes it. */
    arrow: 8,
    /** Fade/scale duration in ms. Ignored under reduced motion. */
    animation: 140,
    /** Extra class for the tooltip element, for your own styling. */
    className: null,
    /** Skip the built-in look entirely and style it yourself. */
    unstyled: false,
    /** Widest the tooltip may get before wrapping. */
    maxWidth: 260,
    /** Where the tooltip is appended. Body avoids every overflow clip. */
    appendTo: null,
    /**
     * A popover is an interactive panel: it gets `role="dialog"` and is wired to
     * the trigger with aria-expanded/aria-controls instead of aria-describedby.
     */
    role: "tooltip",
    /** Constrain to this element's box instead of the viewport. */
    boundary: null,
    /** z-index for the tooltip. */
    zIndex: 2147482000,
  };

  const BASE_STYLE = {
    position: "fixed",
    top: "0",
    left: "0",
    margin: "0",
    padding: "6px 10px",
    borderRadius: "6px",
    background: "#1f2430",
    color: "#f2f4f8",
    font: "13px/1.45 system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    boxShadow: "0 6px 20px rgba(0, 0, 0, 0.28)",
    pointerEvents: "none",
    // Positioned before it is measured, so it must not affect layout meanwhile.
    width: "max-content",
  };

  /**
   * Build a tooltip bound to `trigger`. The element is created once and kept out
   * of the DOM while hidden, so a page with hundreds of triggers pays for only
   * the ones that have actually been shown.
   */
  function createTooltip(trigger, options = {}) {
    if (!trigger) throw new TypeError("createTooltip: a trigger element is required");
    clearTooltip(trigger);

    const settings = { ...tooltipDefaults, ...options };
    const emitter = createEmitter();
    const id = uniqueId("tooltip-js");
    const isPopover = settings.role === "dialog";

    let visible = false;
    let tip = null;
    let arrowEl = null;
    let hideTimer = null;
    let listening = [];
    let frame = null;

    const reduced = () => prefersReducedMotion();
    const ms = () => (reduced() ? 0 : settings.animation);

    /* ------------------------------------------------------------------ *
     * Content
     * ------------------------------------------------------------------ */

    function resolveContent() {
      const c =
        typeof settings.content === "function"
          ? settings.content(trigger)
          : settings.content;
      if (c == null || c === "") return null;
      return c;
    }

    function fillContent(el) {
      const c = resolveContent();
      if (c == null) return false;
      if (c instanceof Element) {
        el.textContent = "";
        el.appendChild(c);
      } else if (settings.html) {
        // The caller opted in; this is their own markup, not user input.
        el.innerHTML = String(c);
      } else {
        el.textContent = String(c);
      }
      return true;
    }

    /* ------------------------------------------------------------------ *
     * Element
     * ------------------------------------------------------------------ */

    function build() {
      if (tip) return tip;

      tip = createElement(
        "div",
        settings.unstyled
          ? { position: "fixed", top: "0", left: "0", width: "max-content" }
          : { ...BASE_STYLE, maxWidth: settings.maxWidth + "px" }
      );
      tip.id = id;
      tip.setAttribute("role", settings.role);
      tip.dataset.tooltipJs = "";
      if (settings.className) tip.className = settings.className;
      tip.style.zIndex = String(settings.zIndex);
      tip.style.opacity = "0";
      // An interactive popover has to receive its own clicks.
      if (isPopover) tip.style.pointerEvents = "auto";

      if (settings.arrow && !settings.unstyled) {
        arrowEl = createElement("div", {
          position: "absolute",
          width: settings.arrow + "px",
          height: settings.arrow + "px",
          background: "inherit",
          transform: "rotate(45deg)",
          // Behind the panel so the rotated square reads as a pointer, not a box.
          zIndex: "-1",
        });
        arrowEl.dataset.tooltipArrow = "";
        tip.appendChild(arrowEl);
      }

      return tip;
    }

    /* ------------------------------------------------------------------ *
     * Positioning
     * ------------------------------------------------------------------ */

    function place() {
      if (!tip || !tip.isConnected) return;

      const anchor = trigger.getBoundingClientRect();
      const box = tip.getBoundingClientRect();
      const result = computePosition(
        anchor,
        { width: box.width, height: box.height },
        {
          placement: settings.placement,
          offset: settings.offset,
          padding: settings.padding,
          flip: settings.flip,
          shift: settings.shift,
          arrowSize: settings.arrow,
          boundary: settings.boundary
            ? settings.boundary.getBoundingClientRect()
            : null,
        }
      );

      tip.style.transform = `translate3d(${result.x}px, ${result.y}px, 0)`;
      tip.dataset.side = result.side;
      tip.dataset.align = result.align;

      if (arrowEl && result.arrow) {
        const half = settings.arrow / 2;
        Object.assign(arrowEl.style, { top: "", right: "", bottom: "", left: "" });
        if (result.arrow.axis === "x") {
          arrowEl.style.left = result.arrow.offset + "px";
          arrowEl.style[result.side === "top" ? "bottom" : "top"] = -half + "px";
        } else {
          arrowEl.style.top = result.arrow.offset + "px";
          arrowEl.style[result.side === "left" ? "right" : "left"] = -half + "px";
        }
      }

      emitter.emit("position", result);
      return result;
    }

    /** Coalesce scroll and resize bursts into one reposition per frame. */
    function schedulePlace() {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        if (!visible) return;
        // A trigger scrolled out of its panel should take the tooltip with it.
        if (!anchorIsVisible(trigger)) {
          controller.hide(true);
          return;
        }
        place();
      });
    }

    function listen() {
      stopListening();
      scrollParents(trigger).forEach((target) => {
        target.addEventListener("scroll", schedulePlace, { passive: true });
        listening.push(() => target.removeEventListener("scroll", schedulePlace));
      });
      window.addEventListener("resize", schedulePlace);
      listening.push(() => window.removeEventListener("resize", schedulePlace));
    }

    function stopListening() {
      listening.forEach((off) => off());
      listening = [];
    }

    /* ------------------------------------------------------------------ *
     * ARIA
     * ------------------------------------------------------------------ */

    const hadDescribedBy = trigger.getAttribute("aria-describedby");
    const originalTitle = trigger.getAttribute("title");

    // A native title would show its own tooltip on top of ours. Park it where it
    // can be restored on destroy — and use it as the content when none was
    // given, which is the whole point of putting a title there.
    if (originalTitle != null) {
      trigger.removeAttribute("title");
      trigger.dataset.tooltipTitle = originalTitle;
      if (settings.content == null || settings.content === "") {
        settings.content = originalTitle;
      }
    }

    if (isPopover) {
      trigger.setAttribute("aria-expanded", "false");
      trigger.setAttribute("aria-controls", id);
    }

    function linkAria() {
      if (isPopover) {
        trigger.setAttribute("aria-expanded", "true");
        return;
      }
      const existing = trigger.getAttribute("aria-describedby");
      trigger.setAttribute("aria-describedby", existing ? `${existing} ${id}` : id);
    }

    function unlinkAria() {
      if (isPopover) {
        trigger.setAttribute("aria-expanded", "false");
        return;
      }
      const existing = trigger.getAttribute("aria-describedby");
      if (!existing) return;
      const next = existing
        .split(/\s+/)
        .filter((token) => token && token !== id)
        .join(" ");
      if (next) trigger.setAttribute("aria-describedby", next);
      else trigger.removeAttribute("aria-describedby");
    }

    /* ------------------------------------------------------------------ *
     * Controller
     * ------------------------------------------------------------------ */

    const controller = {
      trigger,
      settings,
      id,
      get element() {
        return tip;
      },
      get isVisible() {
        return visible;
      },

      show() {
        if (hideTimer !== null) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }
        if (visible) {
          place();
          return controller;
        }

        build();
        if (!fillContent(tip)) return controller; // nothing to say
        if (arrowEl && !arrowEl.isConnected) tip.appendChild(arrowEl);

        (settings.appendTo || document.body).appendChild(tip);
        visible = true;

        // Measure and place before the first paint, or it flashes at (0, 0).
        tip.style.transition = "none";
        place();
        // eslint-disable-next-line no-unused-expressions
        tip.offsetWidth;
        tip.style.transition = reduced()
          ? "none"
          : `opacity ${ms()}ms ease-out, transform ${ms()}ms ease-out`;
        tip.style.opacity = "1";

        linkAria();
        listen();
        emitter.emit("show", controller);
        return controller;
      },

      hide(immediate) {
        if (!visible) return controller;
        visible = false;
        unlinkAria();
        stopListening();

        const remove = function () {
          hideTimer = null;
          if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
        };

        if (immediate || reduced() || !settings.animation) {
          remove();
        } else {
          tip.style.opacity = "0";
          hideTimer = setTimeout(remove, settings.animation);
        }

        emitter.emit("hide", controller);
        return controller;
      },

      toggle() {
        return visible ? controller.hide() : controller.show();
      },

      /** Swap the content and re-place. Accepts the same shapes as `content`. */
      setContent(next) {
        settings.content = next;
        if (visible && tip) {
          // Rebuild in place, keeping the arrow we already created.
          if (arrowEl) arrowEl.remove();
          fillContent(tip);
          if (arrowEl) tip.appendChild(arrowEl);
          place();
        }
        return controller;
      },

      setPlacement(placement) {
        settings.placement = placement;
        if (visible) place();
        return controller;
      },

      /** Re-measure and re-place. Call after changing the trigger's size. */
      update() {
        if (visible) place();
        return controller;
      },

      on(name, fn) {
        return emitter.on(name, fn);
      },

      destroy() {
        teardown(trigger, TOOLTIP_KEY);
      },
    };

    const cleanup = function () {
      if (hideTimer !== null) clearTimeout(hideTimer);
      if (frame !== null) cancelAnimationFrame(frame);
      stopListening();
      unlinkAria();
      emitter.clear();
      if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
      if (isPopover) {
        trigger.removeAttribute("aria-expanded");
        trigger.removeAttribute("aria-controls");
      }
      if (hadDescribedBy === null) trigger.removeAttribute("aria-describedby");
      else trigger.setAttribute("aria-describedby", hadDescribedBy);
      if (trigger.dataset.tooltipTitle != null) {
        trigger.setAttribute("title", trigger.dataset.tooltipTitle);
        delete trigger.dataset.tooltipTitle;
      }
    };

    cleanup.controller = controller;
    trigger[TOOLTIP_KEY] = cleanup;
    return controller;
  }

  /** Get the controller for a trigger, or null if it has no tooltip. */
  function getTooltip(trigger) {
    const handle = trigger && trigger[TOOLTIP_KEY];
    return handle ? handle.controller : null;
  }

  /** Tear the tooltip off `trigger` and restore its attributes. */
  function clearTooltip(trigger) {
    teardown(trigger, TOOLTIP_KEY);
  }

  /* ---------------------------------------------------------------- *
   * triggers.js
   * ---------------------------------------------------------------- */

  const triggerDefaults = {
    /** "hover" | "focus" | "click" | "manual", one or several. */
    trigger: ["hover", "focus"],
    /** Ms before showing. A number sets both; an object sets each. */
    delay: { show: 80, hide: 80 },
    /** Let the pointer move into the tooltip without it closing. */
    interactive: false,
    /** Grace period, in ms, for the pointer to cross the gap into the tooltip. */
    interactiveDebounce: 90,
    /** Escape hides it. */
    closeOnEscape: true,
    /** A click outside the trigger and tooltip hides it. Click triggers only. */
    closeOnOutsideClick: true,
    /** Hide when the page scrolls rather than following along. */
    hideOnScroll: false,
  };

  function normaliseTriggers(value) {
    const list = Array.isArray(value) ? value : String(value).split(/[\s,]+/);
    return list.filter(Boolean);
  }

  function normaliseDelay(value) {
    if (typeof value === "number") return { show: value, hide: value };
    return { show: 0, hide: 0, ...(value || {}) };
  }

  /**
   * Wire the events that open and close a tooltip `controller`.
   * Returns a cleanup, also registered so `destroy()` removes these listeners.
   */
  function attachTriggers(controller, options = {}) {
    if (!controller) throw new TypeError("attachTriggers: controller is required");
    const settings = { ...triggerDefaults, ...options };
    const trigger = controller.trigger;
    const triggers = normaliseTriggers(settings.trigger);
    const delay = normaliseDelay(settings.delay);
    const listeners = [];

    let showTimer = null;
    let hideTimer = null;
    let pointerInside = false;
    let pointerOnTip = false;

    function on(target, type, handler, opts) {
      target.addEventListener(type, handler, opts);
      listeners.push(() => target.removeEventListener(type, handler, opts));
    }

    function clearTimers() {
      if (showTimer !== null) {
        clearTimeout(showTimer);
        showTimer = null;
      }
      if (hideTimer !== null) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    }

    function requestShow(ms) {
      clearTimers();
      const wait = ms == null ? delay.show : ms;
      if (!wait) return void controller.show();
      showTimer = setTimeout(() => {
        showTimer = null;
        controller.show();
      }, wait);
    }

    function requestHide(ms) {
      clearTimers();
      const wait = ms == null ? delay.hide : ms;
      if (!wait) return void controller.hide();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        controller.hide();
      }, wait);
    }

    /** Neither the trigger nor the tooltip is under the pointer any more. */
    function maybeHideAfterLeave() {
      if (!settings.interactive) return requestHide();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (!pointerInside && !pointerOnTip) controller.hide();
      }, Math.max(delay.hide, settings.interactiveDebounce));
    }

    if (triggers.indexOf("hover") !== -1) {
      on(trigger, "pointerenter", (e) => {
        // Touch fires pointerenter too, but a tap should not leave a tooltip
        // stuck open with no way to dismiss it; the click handler covers touch.
        if (e.pointerType === "touch") return;
        pointerInside = true;
        requestShow();
      });
      on(trigger, "pointerleave", (e) => {
        if (e.pointerType === "touch") return;
        pointerInside = false;
        maybeHideAfterLeave();
      });

      // Tapping a hover-triggered tooltip should still reveal it.
      on(trigger, "click", (e) => {
        if (triggers.indexOf("click") !== -1) return; // the click handler owns it
        if (e.pointerType === "mouse" || e.detail > 0) return;
        controller.toggle();
      });
    }

    if (triggers.indexOf("focus") !== -1) {
      on(trigger, "focus", () => requestShow(0));
      on(trigger, "blur", () => requestHide(0));
    }

    if (triggers.indexOf("click") !== -1) {
      on(trigger, "click", (e) => {
        e.preventDefault();
        clearTimers();
        controller.toggle();
      });
    }

    if (settings.interactive) {
      // The tooltip element only exists while shown, so the listeners have to be
      // attached each time rather than once up front.
      const off = controller.on("show", () => {
        const el = controller.element;
        if (!el || el.dataset.tooltipHoverBound) return;
        el.dataset.tooltipHoverBound = "1";
        el.addEventListener("pointerenter", () => {
          pointerOnTip = true;
          clearTimers();
        });
        el.addEventListener("pointerleave", () => {
          pointerOnTip = false;
          maybeHideAfterLeave();
        });
      });
      listeners.push(off);
    }

    if (settings.closeOnEscape) {
      on(document, "keydown", (e) => {
        if (e.key !== "Escape" || !controller.isVisible) return;
        e.stopPropagation();
        controller.hide(true);
        // Escape on an open popover should hand focus back to what opened it.
        if (controller.settings.role === "dialog") trigger.focus({ preventScroll: true });
      });
    }

    if (settings.closeOnOutsideClick && triggers.indexOf("click") !== -1) {
      on(
        document,
        "pointerdown",
        (e) => {
          if (!controller.isVisible) return;
          if (trigger.contains(e.target)) return;
          if (controller.element && controller.element.contains(e.target)) return;
          controller.hide();
        },
        true
      );
    }

    if (settings.hideOnScroll) {
      on(window, "scroll", () => controller.isVisible && controller.hide(true), {
        passive: true,
      });
    }

    const cleanup = function () {
      clearTimers();
      listeners.forEach((off) => off());
      listeners.length = 0;
    };

    // Losing the trigger entirely (a re-render) must not strand the tooltip.
    const offHide = controller.on("hide", () => {
      pointerInside = false;
      pointerOnTip = false;
    });
    listeners.push(offHide);

    return cleanup;
  }

  /* ---------------------------------------------------------------- *
   * autoinit.js
   * ---------------------------------------------------------------- */

  /** Elements carrying this attribute are picked up by autoInit(). */
  const AUTO_SELECTOR = "[data-tooltip]";

  /** Our own markers, which must never be read back as options. */
  const RESERVED = ["tooltip", "tooltipJs", "tooltipArrow", "tooltipTitle", "tooltipHoverBound"];

  /** "3" -> 3, "false" -> false, "" -> true, JSON -> object, "auto" -> "auto". */
  function coerce(raw) {
    if (raw === "") return true; // bare `data-tooltip-thumbnails` reads as on
    if (raw === "true") return true;
    if (raw === "false") return false;
    if (raw === "null") return null;

    // Structured values such as breakpoints have to survive a data attribute.
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.parse(trimmed);
      } catch (e) {
        throw new SyntaxError(`tooltip-js: expected JSON in a data attribute, got ${raw}`);
      }
    }

    const n = Number(raw);
    return trimmed !== "" && !Number.isNaN(n) ? n : raw;
  }

  /** tooltipPlacement -> placement */
  function optionName(datasetKey) {
    const rest = datasetKey.slice("tooltip".length);
    return rest.charAt(0).toLowerCase() + rest.slice(1);
  }

  /**
   * Read options off an element's data attributes.
   *
   * `data-tooltip` may hold a JSON object; individual `data-tooltip-*` attributes
   * are merged over it, which is easier to produce from a CMS field than
   * embedded JSON:
   *
   *   <button data-tooltip="Save this file">
   *   <button data-tooltip='{"content":"Careful","placement":"right"}'>
   *   <button data-tooltip="Delete" data-tooltip-placement="bottom-start">
   */
  function readTooltipOptions(el) {
    const options = {};

    // `data-tooltip` is overwhelmingly used to hold the text itself, so a plain
    // string is read as content and only a JSON object is treated as options.
    const raw = el.getAttribute("data-tooltip");
    const value = raw == null ? "" : raw.trim();
    if (value && value !== "true") {
      if (value.startsWith("{")) {
        try {
          Object.assign(options, JSON.parse(value));
        } catch (e) {
          throw new SyntaxError(
            `tooltip-js: data-tooltip is not valid JSON on <${el.tagName.toLowerCase()}> — ` +
              `received ${raw}`
          );
        }
      } else {
        options.content = raw;
      }
    }

    Object.keys(el.dataset).forEach((key) => {
      if (!key.startsWith("tooltip") || RESERVED.indexOf(key) !== -1) return;
      options[optionName(key)] = coerce(el.dataset[key]);
    });

    return options;
  }

  /** Elements under `root` that want a tooltip and do not already have one. */
  function autoTargets(root, hasTooltip) {
    const scope = root || document;
    const found = [];
    if (scope.matches && scope.matches(AUTO_SELECTOR)) found.push(scope);
    if (scope.querySelectorAll) {
      Array.prototype.push.apply(
        found,
        Array.prototype.slice.call(scope.querySelectorAll(AUTO_SELECTOR))
      );
    }
    // Skip anything already initialised so autoInit is safe to call repeatedly.
    return found.filter((el) => !hasTooltip(el));
  }

  const defaults = Object.assign({}, tooltipDefaults, triggerDefaults);

  function create(container, options) {
    const opts = options || {};
    const settings = Object.assign({}, defaults, opts);

    if (settings.role === "dialog") {
      if (opts.interactive === undefined) settings.interactive = true;
      if (opts.trigger === undefined) settings.trigger = ["click"];
    }

    const controller = createTooltip(container, settings);
    const detach = attachTriggers(controller, settings);
    const previousDestroy = controller.destroy;
    controller.destroy = function () {
      detach();
      previousDestroy();
    };
    return controller;
  }

  function clear(container) {
    const controller = getTooltip(container);
    if (controller) controller.destroy();
    else clearTooltip(container);
  }

  function delegate(root, selector, options) {
    const scope = root || document;
    const made = new Set();

    function ensure(el) {
      if (made.has(el) || getTooltip(el)) return getTooltip(el);
      const controller = create(el, Object.assign({}, options, readTooltipOptions(el)));
      made.add(el);
      return controller;
    }

    function onEnter(e) {
      const el = e.target.closest ? e.target.closest(selector) : null;
      if (!el || !scope.contains(el)) return;
      const controller = ensure(el);
      // The delegated event fired before the instance existed, so the first
      // hover or focus has to be replayed by hand.
      if (controller && !controller.isVisible) controller.show();
    }

    scope.addEventListener("pointerenter", onEnter, true);
    scope.addEventListener("focusin", onEnter, true);

    return function destroyDelegation() {
      scope.removeEventListener("pointerenter", onEnter, true);
      scope.removeEventListener("focusin", onEnter, true);
      made.forEach(function (el) {
        clear(el);
      });
      made.clear();
    };
  }

  function autoInit(root) {
    return autoTargets(root, getTooltip).map(function (el) {
      return create(el, readTooltipOptions(el));
    });
  }

  // Declarative setup: anything with [data-tooltip] starts on its own.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      autoInit(document);
    });
  } else {
    autoInit(document);
  }

  const READERS = {
    get: function (el) {
      return getTooltip(el);
    },
    isVisible: function (el) {
      const c = getTooltip(el);
      return c ? c.isVisible : false;
    },
  };

  const ACTIONS = {
    show: function (c) {
      c.show();
    },
    hide: function (c) {
      c.hide();
    },
    toggle: function (c) {
      c.toggle();
    },
    update: function (c) {
      c.update();
    },
    setContent: function (c, a) {
      c.setContent(a);
    },
    setPlacement: function (c, a) {
      c.setPlacement(a);
    },
  };

  $.fn.Tooltip = function (method, a) {
    if (READERS[method]) {
      return this.length ? READERS[method](this[0]) : null;
    }

    return this.each(function () {
      if (method === "create" || method === undefined) {
        create(this, a);
        return;
      }
      if (method === "clear" || method === "destroy") {
        clear(this);
        return;
      }
      if (ACTIONS[method]) {
        const controller = getTooltip(this);
        if (!controller) {
          throw new Error(
            'tooltip-js: no tooltip on this element — call .Tooltip("create") first'
          );
        }
        ACTIONS[method](controller, a);
        return;
      }
      throw new Error(
        'tooltip-js: unknown method "' + method + '" — expected one of "create", ' +
          '"clear", ' +
          Object.keys(ACTIONS)
            .concat(Object.keys(READERS))
            .map(function (k) {
              return '"' + k + '"';
            })
            .join(", ")
      );
    });
  };

  // Also exposed as a plain object for callers that skip the plugin wrapper.
  $.Tooltip = {
    create: create,
    clear: clear,
    get: getTooltip,
    autoInit: autoInit,
    delegate: delegate,
    defaults: defaults,
    createTooltip: createTooltip,
    clearTooltip: clearTooltip,
    createTooltip: createTooltip,
    attachTriggers: attachTriggers,
    computePosition: computePosition,
    prefersReducedMotion: prefersReducedMotion,
    readTooltipOptions: readTooltipOptions,
  };
})(jQuery);
