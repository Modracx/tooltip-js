/*!
 * tooltip-js — the tooltip element and its lifecycle
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import {
  TOOLTIP_KEY,
  createElement,
  createEmitter,
  isThenable,
  prefersReducedMotion,
  restoreAttribute,
  scrollParents,
  teardown,
  uniqueId,
} from "./core.js";
import { closeInGroup, openInGroup } from "./group.js";
import {
  anchorIsVisible,
  computePosition,
  normalisePlacements,
  parsePlacement,
} from "./position.js";

export const tooltipDefaults = {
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
export function createTooltip(trigger, options = {}) {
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
export function getTooltip(trigger) {
  const handle = trigger && trigger[TOOLTIP_KEY];
  return handle ? handle.controller : null;
}

/** Tear the tooltip off `trigger` and restore its attributes. */
export function clearTooltip(trigger) {
  teardown(trigger, TOOLTIP_KEY);
}
