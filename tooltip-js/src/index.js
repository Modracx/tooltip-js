/*!
 * tooltip-js
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import {
  createTooltip,
  clearTooltip,
  getTooltip,
  tooltipDefaults,
} from "./tooltip.js";
import { attachTriggers, triggerDefaults } from "./triggers.js";
import { computePosition, parsePlacement } from "./position.js";
import { AUTO_SELECTOR, autoTargets, readTooltipOptions } from "./autoinit.js";
import { prefersReducedMotion } from "./core.js";

export {
  createTooltip,
  clearTooltip,
  getTooltip,
  attachTriggers,
  computePosition,
  parsePlacement,
  prefersReducedMotion,
  readTooltipOptions,
  AUTO_SELECTOR,
  tooltipDefaults,
  triggerDefaults,
};

export const defaults = { ...tooltipDefaults, ...triggerDefaults };

/**
 * Attach a tooltip to `trigger`, with its events wired.
 * Any tooltip already on that element is torn down first.
 */
export function create(trigger, options = {}) {
  const settings = { ...defaults, ...options };

  // A popover is interactive by nature: it holds content people click.
  if (settings.role === "dialog") {
    if (options.interactive === undefined) settings.interactive = true;
    if (options.trigger === undefined) settings.trigger = ["click"];
  }

  const controller = createTooltip(trigger, settings);
  const detach = attachTriggers(controller, settings);
  const previousDestroy = controller.destroy;
  controller.destroy = function () {
    detach();
    previousDestroy();
  };
  return controller;
}

/** Tear the tooltip off `trigger`. */
export function clear(trigger) {
  const controller = getTooltip(trigger);
  if (controller) controller.destroy();
  else clearTooltip(trigger);
}

/**
 * One tooltip shared by every element matching `selector` under `root`,
 * created on first use. For a page with hundreds of triggers this is far
 * cheaper than an instance each, and it picks up elements added later.
 */
export function delegate(root, selector, options = {}) {
  const scope = root || document;
  const made = new Set();

  function ensure(el) {
    if (made.has(el) || getTooltip(el)) return getTooltip(el);
    const controller = create(el, { ...options, ...readTooltipOptions(el) });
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

  return function destroy() {
    scope.removeEventListener("pointerenter", onEnter, true);
    scope.removeEventListener("focusin", onEnter, true);
    made.forEach((el) => clear(el));
    made.clear();
  };
}

/**
 * Attach a tooltip to every `[data-tooltip]` element under `root`, reading its
 * options from data attributes. Already-initialised elements are skipped.
 */
export function autoInit(root) {
  return autoTargets(root, getTooltip).map((el) =>
    create(el, readTooltipOptions(el))
  );
}

const Tooltip = {
  create,
  clear,
  get: getTooltip,
  autoInit,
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

export default Tooltip;
