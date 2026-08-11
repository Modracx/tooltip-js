/*!
 * tooltip-js — the tooltip element and its lifecycle
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import {
  TOOLTIP_KEY,
  createElement,
  createEmitter,
  prefersReducedMotion,
  scrollParents,
  teardown,
  uniqueId,
} from "./core.js";
import { anchorIsVisible, computePosition } from "./position.js";

export const tooltipDefaults = {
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
export function createTooltip(trigger, options = {}) {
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
export function getTooltip(trigger) {
  const handle = trigger && trigger[TOOLTIP_KEY];
  return handle ? handle.controller : null;
}

/** Tear the tooltip off `trigger` and restore its attributes. */
export function clearTooltip(trigger) {
  teardown(trigger, TOOLTIP_KEY);
}
