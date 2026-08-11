/*!
 * tooltip-js/triggers — hover, focus, click and touch
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

export const triggerDefaults = {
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
export function attachTriggers(controller, options = {}) {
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
