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
import {
  AUTO_SELECTOR,
  autoTargets,
  observeTargets,
  readTooltipOptions,
} from "./autoinit.js";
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
export function create(trigger, options = {}) {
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
export function autoInit(root, { observe: watch = false } = {}) {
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
export function observe(root) {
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

export default Tooltip;
