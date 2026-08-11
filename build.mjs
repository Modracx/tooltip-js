#!/usr/bin/env node
/*!
 * tooltip-js build — generates the standalone script-tag builds from src/.
 *
 * The ES modules in tooltip-js/src are written so they can be concatenated:
 * imports only ever appear at the top of a file, exports are only ever
 * `export function` / `export const` declarations, and every top-level name is
 * unique across the whole source tree. Stripping the module syntax and joining
 * the files in dependency order therefore produces valid script.
 *
 * Run: node build.mjs
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "tooltip-js", "src");

/** Dependency order. core has no imports; index composes all the layers. */
const MODULES = [
  "core.js",
  "position.js",
  "tooltip.js",
  "triggers.js",
  "autoinit.js",
];

/** Drop the module syntax, keep the declarations. */
function stripModuleSyntax(code) {
  return (
    code
      // `import { a, b } from "./x.js";`, including multi-line forms
      .replace(/^import\s[\s\S]*?from\s*["'][^"']+["'];?[ \t]*$/gm, "")
      // `export function f(` / `export const x =` -> keep the declaration
      .replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/gm, "")
      // `export { a, b };` re-export lists
      .replace(/^export\s*\{[\s\S]*?\}\s*;?[ \t]*$/gm, "")
      // `export default X;`
      .replace(/^export\s+default\s[\s\S]*?;[ \t]*$/gm, "")
      .trim()
  );
}

/** Strip the `/*! ... *\/` banner; the bundle carries its own. */
function stripBanner(code) {
  return code.replace(/^\/\*![\s\S]*?\*\/\s*/, "");
}

async function loadBody() {
  const parts = [];
  for (const name of MODULES) {
    const raw = await readFile(join(src, name), "utf8");
    const body = stripModuleSyntax(stripBanner(raw));
    parts.push(
      `  /* ---------------------------------------------------------------- *\n` +
        `   * ${name}\n` +
        `   * ---------------------------------------------------------------- */\n\n` +
        body
          .split("\n")
          .map((line) => (line.trim() ? "  " + line : ""))
          .join("\n")
    );
  }
  return parts.join("\n\n");
}

const SHARED_COMPOSE = `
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
`;

const VANILLA_TAIL = `
  window.Tooltip = {
    create: create,
    clear: clear,
    get: getTooltip,
    autoInit: autoInit,
    delegate: delegate,
    defaults: defaults,
    // granular control
    createTooltip: createTooltip,
    clearTooltip: clearTooltip,
    createTooltip: createTooltip,
    attachTriggers: attachTriggers,
    computePosition: computePosition,
    // helpers
    prefersReducedMotion: prefersReducedMotion,
    readTooltipOptions: readTooltipOptions,
  };
})();
`;

const JQUERY_TAIL = `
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
`;

function banner(title, note) {
  return (
    `/*!\n` +
    ` * ${title}\n` +
    ` * Kenneth D'silva (Modracx), Copyright (c) 2026\n` +
    ` * Licensed under the MIT License – https://opensource.org/licenses/MIT\n` +
    ` *\n` +
    ` * ${note}\n` +
    ` * GENERATED FROM tooltip-js/src BY build.mjs — DO NOT EDIT BY HAND.\n` +
    ` */\n`
  );
}

const body = await loadBody();

await writeFile(
  join(root, "vanilla", "tooltip-vanilla.js"),
  banner(
    "vanilla js tooltip — tooltips and popovers",
    "Standalone script-tag build. Attaches window.Tooltip."
  ) +
    "(function () {\n" +
    body +
    "\n" +
    SHARED_COMPOSE +
    VANILLA_TAIL,
  "utf8"
);

await writeFile(
  join(root, "jquery", "tooltip-jquery.js"),
  banner(
    "jQuery tooltip — tooltips and popovers",
    "Standalone script-tag build. Registers $.fn.Tooltip."
  ) +
    "(function ($) {\n" +
    body +
    "\n" +
    SHARED_COMPOSE +
    JQUERY_TAIL,
  "utf8"
);

console.log("built vanilla/tooltip-vanilla.js and jquery/tooltip-jquery.js");
