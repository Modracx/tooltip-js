/*!
 * tooltip-js/autoinit — declarative setup from data attributes
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

/** Elements carrying this attribute are picked up by autoInit(). */
export const AUTO_SELECTOR = "[data-tooltip]";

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
export function readTooltipOptions(el) {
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
export function autoTargets(root, hasTooltip) {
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
export function observeTargets(scope, { add, change, remove }) {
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
