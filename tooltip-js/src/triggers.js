/*!
 * tooltip-js/triggers — hover, focus, click and touch
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

import { groupIsWarm } from "./group.js";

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
export function attachTriggers(controller, options = {}) {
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
