/*!
 * tooltip-js — shared internals
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

/** Teardown handle stashed on the trigger element. */
export const TOOLTIP_KEY = Symbol.for("tooltip-js.tooltip");

export function createElement(tag, style = {}) {
  const el = document.createElement(tag);
  Object.assign(el.style, style);
  return el;
}

export function clamp(value, min, max) {
  // A viewport narrower than the tooltip inverts the bounds; keeping `min`
  // authoritative pins it to the left edge rather than flinging it right.
  return Math.min(Math.max(value, min), Math.max(min, max));
}

let counter = 0;
/** Stable unique id, for wiring aria-describedby. */
export function uniqueId(prefix) {
  counter += 1;
  return `${prefix}-${counter}`;
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** The smallest event emitter that does the job. */
export function createEmitter() {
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
export function scrollParents(el) {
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
export function teardown(el, key) {
  if (el && el[key]) {
    el[key]();
    delete el[key];
  }
}
