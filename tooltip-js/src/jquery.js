/*!
 * tooltip-js/jquery — jQuery plugin wrapper
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import { create, clear, autoInit, delegate } from "./index.js";
import { getTooltip } from "./tooltip.js";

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
};

/**
 * Register `$.fn.Tooltip` on a jQuery instance.
 * Call this yourself when jQuery is loaded from a CDN as a global instead of
 * being installed as a dependency.
 */
export function registerTooltipPlugin($) {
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
  $.Tooltip = { create, clear, get: getTooltip, autoInit, delegate };

  return $;
}

// Auto-register against a global jQuery when one is present (CDN / script tag).
const globalJQuery =
  typeof window !== "undefined" ? window.jQuery || window.$ : undefined;

if (globalJQuery && globalJQuery.fn) {
  registerTooltipPlugin(globalJQuery);
}

export default registerTooltipPlugin;
