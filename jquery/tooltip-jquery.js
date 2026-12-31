/*!
 * jQuery tooltip — tooltips and popovers
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 *
 * Standalone file, needs jQuery. Registers $.fn.Tooltip.
 */
(function ($) {
  /* ---------------------------------------------------------------- *
   * core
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
      /** Returns false when any handler returned false, which vetoes `before*`. */
      emit(name, payload) {
        const list = handlers[name];
        if (!list) return true;
        let allowed = true;
        list.slice().forEach((fn) => {
          if (fn(payload) === false) allowed = false;
        });
        return allowed;
      },
      clear() {
        Object.keys(handlers).forEach((k) => delete handlers[k]);
      },
    };
  }

  function isFixed(el) {
    return getComputedStyle(el).position === "fixed";
  }

  function isThenable(value) {
    return !!value && typeof value.then === "function";
  }

  /** Put an attribute back to a value read earlier with getAttribute(). */
  function restoreAttribute(el, name, value) {
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }

  /**
   * Every scrollable ancestor of `el`, plus the window. A tooltip pinned to a
   * trigger inside a scrolling panel has to follow that panel, not just the page.
   */
  function scrollParents(el) {
    const out = [];
    // A fixed element does not move with, and is not clipped by, its ancestors.
    let node = isFixed(el) ? null : el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      if (/auto|scroll|overlay|hidden|clip/.test(cs.overflow + cs.overflowY + cs.overflowX)) {
        out.push(node);
      }
      node = cs.position === "fixed" ? null : node.parentElement;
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
   * group
   * ---------------------------------------------------------------- */

  /** How long after closing a group still counts as in use, in ms. */
  const WARM_MS = 300;

  /** name -> { open, closedAt } */
  const groups = new Map();

  /** Make `controller` the open member, closing whichever one was. */
  function openInGroup(name, controller) {
    if (!name) return;
    const previous = groups.get(name);
    groups.set(name, { open: controller, closedAt: 0 });
    if (previous && previous.open && previous.open !== controller) {
      previous.open.hide(true);
    }
  }

  function closeInGroup(name, controller) {
    const group = name && groups.get(name);
    // A member closed because another opened must not clear the newcomer.
    if (!group || group.open !== controller) return;
    groups.set(name, { open: null, closedAt: Date.now() });
  }

  /** Has a member just been showing? Then the next one should not make them wait. */
  function groupIsWarm(name) {
    const group = name && groups.get(name);
    return !!group && (!!group.open || Date.now() - group.closedAt < WARM_MS);
  }

  /* ---------------------------------------------------------------- *
   * position
   * ---------------------------------------------------------------- */

  const SIDES = ["top", "bottom", "left", "right"];
  const ALIGNMENTS = ["start", "center", "end"];

  /** "top-start" -> { side: "top", align: "start" }. "auto" is a valid side too. */
  function parsePlacement(placement) {
    const [side, align = "center"] = String(placement).split("-");
    if (side !== "auto" && SIDES.indexOf(side) === -1) {
      throw new TypeError(
        `tooltip-js: placement side must be one of ${SIDES.join(", ")}, auto, got "${side}"`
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

  /** Accepts ["left", "bottom"] or "left, bottom". */
  function normalisePlacements(value) {
    if (!value) return [];
    return Array.isArray(value) ? value : String(value).split(/[\s,]+/).filter(Boolean);
  }

  /**
   * Work out where to put `tip` relative to `anchor`.
   *
   * Order matters: settle the side first — the roomiest for "auto", otherwise the
   * preferred one, a fallback or its opposite — then shift along the cross axis to stay on screen, then place the arrow
   * against the anchor's centre — which may no longer be the tooltip's centre
   * once shifting has moved it.
   */
  function computePosition(anchor, tip, options) {
    const {
      placement = "top",
      offset = 8,
      padding = 8,
      flip = true,
      fallbackPlacements = null,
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

    const gap = offset + arrowSize;

    /** Coordinates for one side, and how far it overflows along its own axis. */
    function attempt(side, align) {
      const { x, y } = rawCoords(anchor, tip, side, align, gap);
      return { side, align, x, y, over: overflowOf(x, y, tip, bounds)[side] };
    }

    /** The candidate that overflows least, i.e. has most room. First one wins ties. */
    function roomiest(candidates) {
      return candidates.reduce((best, c) => (c.over < best.over ? c : best));
    }

    function resolve(p) {
      return p.side === "auto"
        ? roomiest(SIDES.map((side) => attempt(side, p.align)))
        : attempt(p.side, p.align);
    }

    let chosen = resolve(requested);

    if (flip && requested.side !== "auto" && chosen.over > 0) {
      const fallbacks = normalisePlacements(fallbackPlacements);
      // Without a list, the opposite side is the only fallback. Either way the
      // move only happens if it is genuinely roomier — otherwise a tooltip taller
      // than the viewport would flap between the two.
      const others = fallbacks.length
        ? fallbacks.map((p) => resolve(parsePlacement(p)))
        : [attempt(OPPOSITE[chosen.side], chosen.align)];
      chosen = others.find((c) => c.over <= 0) || roomiest([chosen].concat(others));
    }

    const { side, align } = chosen;
    let { x, y } = chosen;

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
      flipped: requested.side !== "auto" && side !== requested.side,
      arrow,
    };
  }

  /**
   * Is the anchor still visible, both in the viewport and inside every ancestor
   * that clips it? A tooltip left floating over a trigger that has scrolled out
   * of a panel looks like a bug.
   */
  function anchorIsVisible(anchorEl, clippers = []) {
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const view = { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };
    return [view]
      .concat(clippers.map((el) => el.getBoundingClientRect()))
      .every(
        (box) =>
          rect.bottom > box.top &&
          rect.right > box.left &&
          rect.top < box.bottom &&
          rect.left < box.right
      );
  }

  /* ---------------------------------------------------------------- *
   * tooltip
   * ---------------------------------------------------------------- */

  const tooltipDefaults = {
    /** Text, HTML, an Element, a promise of one, or a function given the trigger. */
    content: null,
    /** Shown while promised content is on its way. */
    // Escaped: a classic script is read in the page's charset, which may not be UTF-8.
    loading: "Loading\u2026",
    /** Shown when promised content is rejected. The next show tries again. */
    loadError: "Could not load this.",
    /** Keep resolved content instead of asking for it on every show. */
    cacheContent: true,
    /** Treat string content as HTML rather than text. */
    html: false,
    /** "top" | "bottom" | "left" | "right", optionally "-start" / "-end",
     *  or "auto" for whichever side has the most room. */
    placement: "top",
    /** Px between the trigger and the tooltip, arrow included. */
    offset: 8,
    /** Keep at least this far from the viewport edge, in px. */
    padding: 8,
    /** Flip to the opposite side when the preferred one does not fit. */
    flip: true,
    /** Placements to try, in order, instead of only the opposite side. */
    fallbackPlacements: null,
    /** Slide along the cross axis to stay on screen. */
    shift: true,
    /** Draw an arrow pointing at the trigger. `0` removes it. */
    arrow: 8,
    /** Fade/scale duration in ms. Ignored under reduced motion. */
    animation: 140,
    /** Extra class for the tooltip element, for your own styling. */
    className: null,
    /** "dark" | "light" | "auto", which follows the system setting. */
    theme: "dark",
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
    /** Follow the pointer: true, or "x" / "y" for one axis only. */
    followCursor: false,
    /** Tooltips sharing a name: one open at a time, no delay between them. */
    group: null,
    /** Popovers: accessible name. Defaults to the trigger's own label. */
    label: null,
    /** Popovers: add a close button. */
    closeButton: false,
    /** Accessible name of the close button. */
    closeLabel: "Close",
    /** Move focus inside on open. `null` means popovers opened by click. */
    autoFocus: null,
    /** z-index for the tooltip. */
    zIndex: 2147482000,
  };

  const BASE_STYLE = {
    position: "fixed",
    top: "0",
    left: "0",
    margin: "0",
    padding: "var(--tooltip-padding, 6px 10px)",
    borderRadius: "var(--tooltip-radius, 6px)",
    font: "var(--tooltip-font, 13px/1.45 system-ui, -apple-system, Segoe UI, Roboto, sans-serif)",
    outline: "none",
    pointerEvents: "none",
    // Positioned before it is measured, so it must not affect layout meanwhile.
    width: "max-content",
  };

  const THEMES = {
    dark: {
      background: "var(--tooltip-bg, #1f2430)",
      color: "var(--tooltip-color, #f2f4f8)",
      boxShadow: "var(--tooltip-shadow, 0 6px 20px rgba(0, 0, 0, 0.28))",
    },
    light: {
      background: "var(--tooltip-bg, #ffffff)",
      color: "var(--tooltip-color, #1f2430)",
      boxShadow:
        "var(--tooltip-shadow, 0 0 0 1px rgba(31, 36, 48, 0.12), 0 6px 20px rgba(0, 0, 0, 0.18))",
    },
  };

  const FOCUSABLE =
    "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), " +
    "select:not([disabled]), textarea:not([disabled]), [contenteditable=true], " +
    '[tabindex]:not([tabindex="-1"])';

  /** Throw on a bad option before anything has been changed. */
  function checkOptions(options) {
    if (options.placement !== undefined) parsePlacement(options.placement);
    normalisePlacements(options.fallbackPlacements).forEach(parsePlacement);
    if (options.theme !== undefined && options.theme !== "auto" && !THEMES[options.theme]) {
      throw new TypeError(
        `tooltip-js: theme must be one of dark, light, auto, got "${options.theme}"`
      );
    }
  }

  /**
   * Build a tooltip bound to `trigger`. The element is created once and kept out
   * of the DOM while hidden, so a page with hundreds of triggers pays for only
   * the ones that have actually been shown.
   */
  function createTooltip(trigger, options = {}) {
    if (!trigger) throw new TypeError("createTooltip: a trigger element is required");
    checkOptions(options);
    clearTooltip(trigger);

    const settings = { ...tooltipDefaults, ...options };
    const emitter = createEmitter();
    const id = uniqueId("tooltip-js");
    const isPopover = () => settings.role === "dialog";

    let visible = false;
    let destroyed = false;
    let restoringFocus = false;
    let tip = null;
    let arrowEl = null;
    let closeEl = null;
    let hideTimer = null;
    let listening = [];
    let clippers = [];
    let frame = null;
    let cursor = null;
    /** The promise being waited for, and the last value one resolved to. */
    let pending = null;
    let loaded = null;

    const reduced = () => prefersReducedMotion();
    const ms = () => (reduced() ? 0 : settings.animation);

    /* ------------------------------------------------------------------ *
     * Content
     * ------------------------------------------------------------------ */

    /** Put `c` in the tooltip. False, and no change, when there is nothing to say. */
    function fill(c) {
      if (c == null || c === "") return false;
      const hadFocus = tip.contains(document.activeElement);

      if (c instanceof Element) {
        tip.textContent = "";
        tip.appendChild(c);
      } else if (settings.html) {
        // The caller opted in; this is their own markup, not user input.
        tip.innerHTML = String(c);
      } else {
        tip.textContent = String(c);
      }
      tip.removeAttribute("aria-busy");
      if (arrowEl) tip.appendChild(arrowEl);
      if (closeEl) tip.appendChild(closeEl);

      // Replacing the content may have removed what was focused, and a popover
      // that was still loading had nothing inside to focus yet.
      const active = document.activeElement;
      if (hadFocus && (active === tip || !tip.contains(active))) focusInside();
      return true;
    }

    function render() {
      if (loaded) return fill(loaded.value);
      if (!pending) {
        const c =
          typeof settings.content === "function"
            ? settings.content(trigger)
            : settings.content;
        if (!isThenable(c)) return fill(c);
        wait(c);
      }
      fill(settings.loading || tooltipDefaults.loading);
      tip.setAttribute("aria-busy", "true");
      return true;
    }

    function wait(promise) {
      pending = promise;
      Promise.resolve(promise).then(
        (value) => {
          // Superseded by setContent(), or the tooltip is gone.
          if (pending !== promise) return;
          pending = null;
          if (settings.cacheContent) loaded = { value };
          settle(value);
          emitter.emit("load", value);
        },
        (error) => {
          if (pending !== promise) return;
          pending = null;
          settle(settings.loadError);
          emitter.emit("error", error);
        }
      );
    }

    function settle(value) {
      if (!visible) return;
      if (fill(value)) place();
      else close(true, true);
    }

    function forgetContent() {
      pending = null;
      loaded = null;
    }

    function refreshContent() {
      if (!visible) return;
      if (render()) place();
      else close(true, true);
    }

    /* ------------------------------------------------------------------ *
     * Element
     * ------------------------------------------------------------------ */

    function build() {
      if (tip) return;
      tip = createElement("div");
      tip.id = id;
      tip.dataset.tooltipJs = "";
      tip.addEventListener("keydown", onTipKeydown);
    }

    function themeName() {
      if (settings.theme !== "auto") return settings.theme;
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }

    /** Bring the element in line with the settings, whatever it looked like. */
    function dress() {
      const theme = themeName();
      const styled = !settings.unstyled;
      const closable = isPopover() && settings.closeButton;

      tip.removeAttribute("style");
      Object.assign(
        tip.style,
        styled
          ? { ...BASE_STYLE, ...THEMES[theme], maxWidth: settings.maxWidth + "px" }
          : { position: "fixed", top: "0", left: "0", width: "max-content" }
      );
      tip.style.zIndex = String(settings.zIndex);
      tip.style.opacity = "0";
      // Anything the pointer may enter has to receive its events.
      if (isPopover() || settings.interactive) tip.style.pointerEvents = "auto";
      if (styled && closable) tip.style.paddingRight = "32px";

      tip.className = settings.className || "";
      tip.dataset.theme = theme;
      tip.setAttribute("role", settings.role);
      if (isPopover()) {
        tip.tabIndex = -1;
        const name =
          settings.label || trigger.getAttribute("aria-label") || trigger.textContent.trim();
        restoreAttribute(tip, "aria-label", name || null);
      } else {
        tip.removeAttribute("tabindex");
        tip.removeAttribute("aria-label");
      }

      if (arrowEl) arrowEl.remove();
      arrowEl = null;
      if (settings.arrow && styled) {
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

      if (closable) {
        if (!closeEl) {
          closeEl = createElement("button");
          closeEl.type = "button";
          closeEl.textContent = "\u00d7";
          closeEl.dataset.tooltipClose = "";
          closeEl.addEventListener("click", () => controller.hide());
          tip.appendChild(closeEl);
        }
        closeEl.setAttribute("aria-label", settings.closeLabel);
        closeEl.removeAttribute("style");
        if (styled) {
          Object.assign(closeEl.style, {
            position: "absolute",
            top: "4px",
            right: "4px",
            width: "24px",
            height: "24px",
            padding: "0",
            border: "0",
            borderRadius: "4px",
            background: "transparent",
            color: "inherit",
            font: "18px/1 system-ui, sans-serif",
            cursor: "pointer",
          });
        }
      } else if (closeEl) {
        closeEl.remove();
        closeEl = null;
      }
    }

    /** Place it before the first paint, or it flashes at (0, 0). */
    function present(fade) {
      const parent = settings.appendTo || document.body;
      if (tip.parentNode !== parent) parent.appendChild(tip);
      tip.style.transition = "none";
      if (!fade) tip.style.opacity = "1";
      place();
      // eslint-disable-next-line no-unused-expressions
      tip.offsetWidth;
      // Easing the position as well would make it trail behind the pointer.
      tip.style.transition = reduced()
        ? "none"
        : `opacity ${ms()}ms ease-out` +
          (settings.followCursor ? "" : `, transform ${ms()}ms ease-out`);
      tip.style.opacity = "1";
    }

    /* ------------------------------------------------------------------ *
     * Focus
     * ------------------------------------------------------------------ */

    function focusables() {
      return Array.prototype.filter.call(
        tip.querySelectorAll(FOCUSABLE),
        (el) => el.getClientRects().length > 0
      );
    }

    function focusInside() {
      const target =
        tip.querySelector("[autofocus]") || focusables().find((el) => el !== closeEl) || tip;
      target.focus({ preventScroll: true });
    }

    function shouldAutoFocus() {
      if (settings.autoFocus !== null) return !!settings.autoFocus;
      return isPopover() && /click/.test(String(settings.trigger));
    }

    function returnFocus() {
      // Tells the focus trigger that this is not the user arriving.
      restoringFocus = true;
      trigger.focus({ preventScroll: true });
      restoringFocus = false;
    }

    /**
     * The popover sits at the end of <body>, so tabbing past either edge would
     * land somewhere unrelated. Close and go back to the trigger instead.
     */
    function onTipKeydown(e) {
      if (e.key !== "Tab" || !isPopover()) return;
      const list = focusables();
      const active = document.activeElement;
      const leaving = e.shiftKey
        ? active === tip || active === list[0]
        : !list.length || active === list[list.length - 1];
      if (!leaving) return;
      e.preventDefault();
      controller.hide();
      returnFocus();
    }

    /* ------------------------------------------------------------------ *
     * Positioning
     * ------------------------------------------------------------------ */

    function anchorRect() {
      const rect = trigger.getBoundingClientRect();
      const follow = settings.followCursor;
      // Shown by focus or from script: there is no pointer to follow.
      if (!follow || !cursor) return rect;
      const alongX = follow !== "y";
      const alongY = follow !== "x";
      return {
        left: alongX ? cursor.x : rect.left,
        right: alongX ? cursor.x : rect.right,
        top: alongY ? cursor.y : rect.top,
        bottom: alongY ? cursor.y : rect.bottom,
        width: alongX ? 0 : rect.width,
        height: alongY ? 0 : rect.height,
      };
    }

    function place() {
      if (!tip || !tip.isConnected) return;

      const box = tip.getBoundingClientRect();
      const result = computePosition(
        anchorRect(),
        { width: box.width, height: box.height },
        {
          placement: settings.placement,
          offset: settings.offset,
          padding: settings.padding,
          flip: settings.flip,
          fallbackPlacements: settings.fallbackPlacements,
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

    /** Coalesce scroll, resize and pointer bursts into one reposition per frame. */
    function schedulePlace() {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        if (!visible) return;
        // A trigger scrolled out of its panel should take the tooltip with it.
        if (!anchorIsVisible(trigger, clippers)) {
          close(true, true);
          return;
        }
        place();
      });
    }

    function onPointer(e) {
      if (!settings.followCursor || e.pointerType === "touch") return;
      cursor = { x: e.clientX, y: e.clientY };
      if (visible) schedulePlace();
    }

    function onPointerGone() {
      // Keep the last spot while still showing, or it would jump as it fades.
      if (!visible) cursor = null;
    }

    function listen() {
      stopListening();
      const parents = scrollParents(trigger);
      clippers = parents.filter((target) => target !== window);
      parents.forEach((target) => {
        target.addEventListener("scroll", schedulePlace, { passive: true });
        listening.push(() => target.removeEventListener("scroll", schedulePlace));
      });
      window.addEventListener("resize", schedulePlace);
      listening.push(() => window.removeEventListener("resize", schedulePlace));

      // Losing the trigger entirely (a re-render) must not strand the tooltip.
      if (typeof MutationObserver !== "undefined") {
        const observer = new MutationObserver(() => {
          if (!trigger.isConnected) close(true, true);
        });
        const root = trigger.getRootNode();
        observer.observe(document, { childList: true, subtree: true });
        if (root !== document) observer.observe(root, { childList: true, subtree: true });
        listening.push(() => observer.disconnect());
      }

      if (settings.theme === "auto" && window.matchMedia) {
        const query = window.matchMedia("(prefers-color-scheme: dark)");
        const retheme = () => {
          dress();
          present();
        };
        query.addEventListener("change", retheme);
        listening.push(() => query.removeEventListener("change", retheme));
      }
    }

    function stopListening() {
      listening.forEach((off) => off());
      listening = [];
    }

    /* ------------------------------------------------------------------ *
     * ARIA
     * ------------------------------------------------------------------ */

    const original = {};
    ["aria-describedby", "aria-expanded", "aria-controls", "aria-haspopup"].forEach((name) => {
      original[name] = trigger.getAttribute(name);
    });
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

    function restoreAria() {
      Object.keys(original).forEach((name) => restoreAttribute(trigger, name, original[name]));
    }

    function linkAria() {
      if (isPopover()) {
        trigger.setAttribute("aria-haspopup", "dialog");
        trigger.setAttribute("aria-controls", id);
        trigger.setAttribute("aria-expanded", String(visible));
        return;
      }
      if (!visible) return;
      const existing = trigger.getAttribute("aria-describedby");
      trigger.setAttribute("aria-describedby", existing ? `${existing} ${id}` : id);
    }

    function unlinkAria() {
      if (isPopover()) {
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

    linkAria();

    /* ------------------------------------------------------------------ *
     * Controller
     * ------------------------------------------------------------------ */

    /** `force` skips beforeHide, for when staying open is not an option. */
    function close(immediate, force) {
      if (!visible) return;
      if (!force && !emitter.emit("beforeHide", controller)) return;
      visible = false;
      cursor = null;
      unlinkAria();
      stopListening();
      closeInGroup(settings.group, controller);
      if (tip.contains(document.activeElement)) returnFocus();

      const remove = function () {
        hideTimer = null;
        if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
      };

      if (immediate || !ms()) {
        remove();
      } else {
        tip.style.opacity = "0";
        tip.style.pointerEvents = "none";
        hideTimer = setTimeout(remove, settings.animation);
      }

      emitter.emit("hide", controller);
    }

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
      /** True while focus is being handed back to the trigger. */
      get isRestoringFocus() {
        return restoringFocus;
      },

      show() {
        if (visible) {
          place();
          return controller;
        }
        if (destroyed || !trigger.isConnected) return controller;
        if (!emitter.emit("beforeShow", controller)) return controller;

        build();
        if (!render()) return controller; // nothing to say
        // Still fading out from last time.
        if (hideTimer !== null) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }

        openInGroup(settings.group, controller);
        visible = true;
        dress();
        present(true);
        linkAria();
        listen();
        if (shouldAutoFocus()) focusInside();
        emitter.emit("show", controller);
        return controller;
      },

      hide(immediate) {
        close(immediate, false);
        return controller;
      },

      toggle() {
        return visible ? controller.hide() : controller.show();
      },

      /** Swap the content and re-place. Accepts the same shapes as `content`. */
      setContent(next) {
        return controller.setOptions({ content: next });
      },

      setPlacement(placement) {
        return controller.setOptions({ placement });
      },

      /** Change any options in place, whether showing or not. */
      setOptions(next) {
        const changes = {};
        Object.keys(next || {}).forEach((key) => {
          if (next[key] !== undefined) changes[key] = next[key];
        });
        checkOptions(changes);
        if (destroyed) return controller;

        if (visible) unlinkAria();
        if ("role" in changes) restoreAria();
        if ("group" in changes && visible) closeInGroup(settings.group, controller);
        Object.assign(settings, changes);
        linkAria();
        emitter.emit("options", changes);

        if ("content" in changes) forgetContent();
        if (visible) {
          if ("group" in changes) openInGroup(settings.group, controller);
          // Moving or rewording keeps the element, so the move can be eased.
          const light = ["content", "placement"];
          if (Object.keys(changes).some((key) => light.indexOf(key) === -1)) {
            dress();
            present();
            listen();
          }
          if ("content" in changes || "html" in changes) refreshContent();
          else place();
        }
        return controller;
      },

      /** Re-measure and re-place. Call after changing the trigger's size. */
      update() {
        if (visible) place();
        return controller;
      },

      /** Hand focus back to the trigger without its focus reopening anything. */
      returnFocus() {
        returnFocus();
        return controller;
      },

      on(name, fn) {
        return emitter.on(name, fn);
      },

      destroy() {
        teardown(trigger, TOOLTIP_KEY);
      },
    };

    ["pointerenter", "pointermove"].forEach((type) => trigger.addEventListener(type, onPointer));
    trigger.addEventListener("pointerleave", onPointerGone);

    const cleanup = function () {
      // Lets the trigger layer remove its own listeners.
      emitter.emit("destroy", controller);
      destroyed = true;
      if (hideTimer !== null) clearTimeout(hideTimer);
      if (frame !== null) cancelAnimationFrame(frame);
      stopListening();
      forgetContent();
      closeInGroup(settings.group, controller);
      ["pointerenter", "pointermove"].forEach((type) =>
        trigger.removeEventListener(type, onPointer)
      );
      trigger.removeEventListener("pointerleave", onPointerGone);
      if (tip && tip.contains(document.activeElement)) returnFocus();
      visible = false;
      emitter.clear();
      if (tip && tip.parentNode) tip.parentNode.removeChild(tip);
      restoreAria();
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
   * triggers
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
    /** A press outside hides it: any press for click triggers, a tap for hover. */
    closeOnOutsideClick: true,
    /** Hide when the page or a panel around the trigger scrolls. */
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
   * Returns a cleanup; `controller.destroy()` runs it too.
   */
  function attachTriggers(controller, options = {}) {
    if (!controller) throw new TypeError("attachTriggers: controller is required");
    // Kept on the controller, so setOptions() reaches these as well.
    const settings = controller.settings;
    Object.keys(triggerDefaults).forEach((key) => {
      if (options[key] !== undefined) settings[key] = options[key];
      else if (settings[key] === undefined) settings[key] = triggerDefaults[key];
    });

    const trigger = controller.trigger;
    let listeners = [];
    let tipListeners = [];
    let boundTip = null;

    let showTimer = null;
    let hideTimer = null;
    let pointerInside = false;
    let pointerOnTip = false;
    /** Was it showing when the current press began? Null when there is no press. */
    let shownAtPress = null;
    let pressType = null;

    const delay = () => normaliseDelay(settings.delay);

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
      // Moving along a toolbar: the user has already waited once.
      const wait = groupIsWarm(settings.group) ? 0 : ms == null ? delay().show : ms;
      if (!wait) return void controller.show();
      showTimer = setTimeout(() => {
        showTimer = null;
        controller.show();
      }, wait);
    }

    function requestHide(ms) {
      clearTimers();
      const wait = ms == null ? delay().hide : ms;
      if (!wait) return void controller.hide();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        controller.hide();
      }, wait);
    }

    /** Neither the trigger nor the tooltip is under the pointer any more. */
    function maybeHideAfterLeave() {
      if (!settings.interactive) return requestHide();
      clearTimers();
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (!pointerInside && !pointerOnTip) controller.hide();
      }, Math.max(delay().hide, settings.interactiveDebounce));
    }

    function inTip(node) {
      return !!node && !!controller.element && controller.element.contains(node);
    }

    /** A press focuses the trigger first, which may already have opened it. */
    function toggleFromPress(e) {
      clearTimers();
      const shown = e.detail > 0 && shownAtPress !== null ? shownAtPress : controller.isVisible;
      shownAtPress = null;
      if (shown) controller.hide();
      else controller.show();
    }

    function bind() {
      const triggers = normaliseTriggers(settings.trigger);
      const has = (name) => triggers.indexOf(name) !== -1;

      on(trigger, "pointerdown", (e) => {
        shownAtPress = controller.isVisible;
        pressType = e.pointerType;
      });

      if (has("hover")) {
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
      }

      if (has("focus")) {
        on(trigger, "focus", () => {
          if (!controller.isRestoringFocus) requestShow(0);
        });
        on(trigger, "blur", (e) => {
          // Moving into the tooltip, by keyboard or by pressing on it.
          if (inTip(e.relatedTarget) || (settings.interactive && pointerOnTip)) return;
          requestHide(0);
        });
      }

      if (has("click")) {
        on(trigger, "click", (e) => {
          e.preventDefault();
          toggleFromPress(e);
        });
      } else if (has("hover")) {
        // Tapping a hover-triggered tooltip should still reveal it. A mouse click
        // changes nothing: the pointer is already there.
        on(trigger, "click", (e) => {
          if (e.detail > 0 && pressType !== "touch") return;
          toggleFromPress(e);
        });
      }

      if (settings.closeOnEscape) {
        on(document, "keydown", (e) => {
          if (e.key !== "Escape" || !controller.isVisible) return;
          e.stopPropagation();
          controller.hide(true);
          // Escape on an open popover should hand focus back to what opened it.
          if (settings.role === "dialog" && !controller.isVisible) controller.returnFocus();
        });
      }

      if (settings.closeOnOutsideClick && (has("click") || has("hover"))) {
        on(
          document,
          "pointerdown",
          (e) => {
            if (!controller.isVisible) return;
            // With a mouse, leaving the trigger already closes a hover tooltip.
            if (!has("click") && e.pointerType !== "touch") return;
            if (trigger.contains(e.target) || inTip(e.target)) return;
            controller.hide();
          },
          true
        );
      }

      if (settings.hideOnScroll) {
        // Scroll events do not bubble, but they can be captured on the way down.
        on(
          window,
          "scroll",
          (e) => {
            if (controller.isVisible && e.target.contains(trigger)) controller.hide(true);
          },
          { capture: true, passive: true }
        );
      }

      if (controller.isVisible) bindTip();
    }

    function unbind() {
      listeners.forEach((off) => off());
      listeners = [];
      tipListeners.forEach((off) => off());
      tipListeners = [];
      boundTip = null;
    }

    // The tooltip element does not exist until first shown.
    function bindTip() {
      const el = controller.element;
      if (!settings.interactive || !el || el === boundTip) return;
      boundTip = el;
      const onTip = (type, handler) => {
        el.addEventListener(type, handler);
        tipListeners.push(() => el.removeEventListener(type, handler));
      };
      const triggers = normaliseTriggers(settings.trigger);

      if (triggers.indexOf("hover") !== -1) {
        onTip("pointerenter", () => {
          pointerOnTip = true;
          clearTimers();
        });
        onTip("pointerleave", () => {
          pointerOnTip = false;
          maybeHideAfterLeave();
        });
      }
      if (triggers.indexOf("focus") !== -1) {
        onTip("focusout", (e) => {
          if (inTip(e.relatedTarget) || trigger.contains(e.relatedTarget)) return;
          if (!pointerOnTip && !pointerInside) requestHide(0);
        });
      }
    }

    bind();

    const offs = [
      controller.on("show", bindTip),
      controller.on("hide", () => {
        pointerInside = false;
        pointerOnTip = false;
      }),
      controller.on("options", (changes) => {
        if (!Object.keys(triggerDefaults).some((key) => key in changes)) return;
        if (showTimer !== null) clearTimers();
        unbind();
        bind();
      }),
      controller.on("destroy", () => cleanup()),
    ];

    function cleanup() {
      clearTimers();
      unbind();
      offs.forEach((off) => off());
    }

    return cleanup;
  }

  /* ---------------------------------------------------------------- *
   * autoinit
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

  /**
   * Watch `scope` and report `[data-tooltip]` elements that come, go or change.
   * One element with broken JSON must not stop the rest, so errors are logged.
   */
  function observeTargets(scope, { add, change, remove }) {
    const attempt = (fn, node) => {
      try {
        fn(node);
      } catch (e) {
        console.error(e);
      }
    };
    const each = (node, fn) => {
      if (node.nodeType !== 1) return;
      if (node.matches(AUTO_SELECTOR)) attempt(fn, node);
      node.querySelectorAll(AUTO_SELECTOR).forEach((el) => attempt(fn, el));
    };

    const observer = new MutationObserver((records) => {
      records.forEach((record) => {
        if (record.type === "attributes") {
          attempt(record.target.matches(AUTO_SELECTOR) ? change : remove, record.target);
          return;
        }
        // An element that was only moved is connected again by now.
        record.removedNodes.forEach((node) => {
          if (!node.isConnected) each(node, remove);
        });
        record.addedNodes.forEach((node) => {
          if (node.isConnected) each(node, add);
        });
      });
    });
    observer.observe(scope, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-tooltip"],
    });
    return () => observer.disconnect();
  }

  /* ---------------------------------------------------------------- *
   * index
   * ---------------------------------------------------------------- */

  const defaults = { ...tooltipDefaults, ...triggerDefaults };

  /**
   * A popover is interactive by nature: it holds content people click. Returns
   * the trigger options its role implies, minus any the caller chose.
   */
  function roleOptions(role, chosen) {
    const implied =
      role === "dialog"
        ? { interactive: true, trigger: ["click"] }
        : { interactive: defaults.interactive, trigger: defaults.trigger };
    Object.keys(implied).forEach((key) => {
      if (chosen[key] !== undefined) delete implied[key];
    });
    return implied;
  }

  /**
   * Attach a tooltip to `trigger`, with its events wired.
   * Any tooltip already on that element is torn down first.
   */
  function create(trigger, options = {}) {
    const chosen = { ...options };
    const settings = { ...defaults, ...options, ...roleOptions(options.role, options) };

    const controller = createTooltip(trigger, settings);
    attachTriggers(controller);

    const setOptions = controller.setOptions;
    controller.setOptions = function (next) {
      const changes = { ...next };
      Object.assign(chosen, changes);
      // Switching role brings its usual triggers along.
      return setOptions(
        changes.role && changes.role !== controller.settings.role
          ? { ...roleOptions(changes.role, chosen), ...changes }
          : changes
      );
    };
    return controller;
  }

  /** Tear the tooltip off `trigger`. */
  function clear(trigger) {
    const controller = getTooltip(trigger);
    if (controller) controller.destroy();
    else clearTooltip(trigger);
  }

  /**
   * One tooltip shared by every element matching `selector` under `root`,
   * created on first use. For a page with hundreds of triggers this is far
   * cheaper than an instance each, and it picks up elements added later.
   */
  function delegate(root, selector, options = {}) {
    const scope = root || document;
    const made = new Set();

    // Runs in the capture phase, before the event reaches the element itself, so
    // the instance made here receives this same event and applies its own
    // triggers and delays to it.
    function onFirstUse(e) {
      const el = e.target.closest ? e.target.closest(selector) : null;
      if (!el || !scope.contains(el) || made.has(el) || getTooltip(el)) return;
      create(el, { ...options, ...readTooltipOptions(el) });
      made.add(el);
    }

    const events = ["pointerenter", "pointerdown", "focus", "click"];
    events.forEach((type) => scope.addEventListener(type, onFirstUse, true));

    return function destroy() {
      events.forEach((type) => scope.removeEventListener(type, onFirstUse, true));
      made.forEach((el) => clear(el));
      made.clear();
    };
  }

  /** Elements set up from their attributes, as opposed to by a create() call. */
  const declared = new WeakSet();

  /**
   * Attach a tooltip to every `[data-tooltip]` element under `root`, reading its
   * options from data attributes. Already-initialised elements are skipped.
   * With `observe`, elements added later are picked up as well.
   */
  function autoInit(root, { observe: watch = false } = {}) {
    const made = autoTargets(root, getTooltip).map((el) => {
      const controller = create(el, readTooltipOptions(el));
      declared.add(el);
      return controller;
    });
    if (watch) observe(root);
    return made;
  }

  /** root -> stop, so that observing twice does not do everything twice. */
  const observers = new WeakMap();

  /**
   * Keep `[data-tooltip]` elements under `root` in step with the DOM: set up new
   * ones, follow changes to the attribute, tear down removed ones. Returns a
   * function that stops watching and leaves existing tooltips in place.
   */
  function observe(root) {
    const scope = root || document;
    if (observers.has(scope)) return observers.get(scope);

    const disconnect = observeTargets(scope, {
      add: (node) => autoInit(node),
      change: (el) => {
        const controller = getTooltip(el);
        if (!controller) autoInit(el);
        else if (declared.has(el)) controller.setOptions(readTooltipOptions(el));
      },
      remove: (el) => {
        if (declared.has(el)) clear(el);
      },
    });
    const stop = function () {
      disconnect();
      observers.delete(scope);
    };
    observers.set(scope, stop);
    autoInit(scope);
    return stop;
  }

  const Tooltip = {
    create,
    clear,
    get: getTooltip,
    autoInit,
    observe,
    delegate,
    defaults,
    // granular control
    createTooltip,
    clearTooltip,
    attachTriggers,
    computePosition,
    // helpers
    prefersReducedMotion,
    readTooltipOptions,
  };

  /* ---------------------------------------------------------------- *
   * jquery
   * ---------------------------------------------------------------- */

  /** Methods that read from the first element instead of iterating the set. */
  const READERS = {
    get: (el) => getTooltip(el),
    isVisible: (el) => {
      const c = getTooltip(el);
      return c ? c.isVisible : false;
    },
  };

  /** Methods forwarded to the controller on every matched element. */
  const ACTIONS = {
    show: (c) => c.show(),
    hide: (c) => c.hide(),
    toggle: (c) => c.toggle(),
    update: (c) => c.update(),
    setContent: (c, a) => c.setContent(a),
    setPlacement: (c, a) => c.setPlacement(a),
    setOptions: (c, a) => c.setOptions(a),
  };

  /**
   * Register `$.fn.Tooltip` on a jQuery instance.
   * Call this yourself when jQuery is loaded from a CDN as a global instead of
   * being installed as a dependency.
   */
  function registerTooltipPlugin($) {
    if (!$ || !$.fn) {
      throw new TypeError("tooltip-js/jquery: a jQuery instance is required");
    }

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
          `tooltip-js: unknown method "${method}" — expected one of "create", ` +
            `"clear", ${Object.keys(ACTIONS).concat(Object.keys(READERS)).map((k) => `"${k}"`).join(", ")}`
        );
      });
    };

    // Also exposed as a plain object for callers that skip the plugin wrapper.
    $.Tooltip = Tooltip;

    return $;
  }

  registerTooltipPlugin($);

  // Declarative setup: anything with [data-tooltip] starts on its own.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      autoInit(document);
    });
  } else {
    autoInit(document);
  }
})(jQuery);
