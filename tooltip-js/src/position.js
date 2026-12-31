/*!
 * tooltip-js/position — placement, flipping, shifting and the arrow
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import { clamp } from "./core.js";

export const SIDES = ["top", "bottom", "left", "right"];
export const ALIGNMENTS = ["start", "center", "end"];

/** "top-start" -> { side: "top", align: "start" }. "auto" is a valid side too. */
export function parsePlacement(placement) {
  const [side, align = "center"] = String(placement).split("-");
  if (side !== "auto" && SIDES.indexOf(side) === -1) {
    throw new TypeError(
      `tooltip-js: placement side must be one of ${SIDES.join(", ")}, auto, got "${side}"`
    );
  }
  if (ALIGNMENTS.indexOf(align) === -1) {
    throw new TypeError(
      `tooltip-js: placement alignment must be one of ${ALIGNMENTS.join(", ")}, got "${align}"`
    );
  }
  return { side, align };
}

const OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };

export function isVertical(side) {
  return side === "top" || side === "bottom";
}

/** Where the tooltip sits for a given side/alignment, before any correction. */
function rawCoords(anchor, tip, side, align, offset) {
  let x;
  let y;

  if (isVertical(side)) {
    y = side === "top" ? anchor.top - tip.height - offset : anchor.bottom + offset;
    if (align === "start") x = anchor.left;
    else if (align === "end") x = anchor.right - tip.width;
    else x = anchor.left + (anchor.width - tip.width) / 2;
  } else {
    x = side === "left" ? anchor.left - tip.width - offset : anchor.right + offset;
    if (align === "start") y = anchor.top;
    else if (align === "end") y = anchor.bottom - tip.height;
    else y = anchor.top + (anchor.height - tip.height) / 2;
  }

  return { x, y };
}

/** How far a box at (x, y) overflows the viewport box, per edge. */
function overflowOf(x, y, tip, bounds) {
  return {
    top: bounds.top - y,
    bottom: y + tip.height - bounds.bottom,
    left: bounds.left - x,
    right: x + tip.width - bounds.right,
  };
}

/** Accepts ["left", "bottom"] or "left, bottom". */
export function normalisePlacements(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : String(value).split(/[\s,]+/).filter(Boolean);
}

/**
 * Work out where to put `tip` relative to `anchor`.
 *
 * Order matters: settle the side first — the roomiest for "auto", otherwise the
 * preferred one, a fallback or its opposite — then shift along the cross axis to stay on screen, then place the arrow
 * against the anchor's centre — which may no longer be the tooltip's centre
 * once shifting has moved it.
 */
export function computePosition(anchor, tip, options) {
  const {
    placement = "top",
    offset = 8,
    padding = 8,
    flip = true,
    fallbackPlacements = null,
    shift = true,
    arrowSize = 0,
    boundary = null,
  } = options || {};

  const requested = parsePlacement(placement);
  const view = boundary || {
    top: 0,
    left: 0,
    right: window.innerWidth,
    bottom: window.innerHeight,
  };
  const bounds = {
    top: view.top + padding,
    left: view.left + padding,
    right: view.right - padding,
    bottom: view.bottom - padding,
  };

  const gap = offset + arrowSize;

  /** Coordinates for one side, and how far it overflows along its own axis. */
  function attempt(side, align) {
    const { x, y } = rawCoords(anchor, tip, side, align, gap);
    return { side, align, x, y, over: overflowOf(x, y, tip, bounds)[side] };
  }

  /** The candidate that overflows least, i.e. has most room. First one wins ties. */
  function roomiest(candidates) {
    return candidates.reduce((best, c) => (c.over < best.over ? c : best));
  }

  function resolve(p) {
    return p.side === "auto"
      ? roomiest(SIDES.map((side) => attempt(side, p.align)))
      : attempt(p.side, p.align);
  }

  let chosen = resolve(requested);

  if (flip && requested.side !== "auto" && chosen.over > 0) {
    const fallbacks = normalisePlacements(fallbackPlacements);
    // Without a list, the opposite side is the only fallback. Either way the
    // move only happens if it is genuinely roomier — otherwise a tooltip taller
    // than the viewport would flap between the two.
    const others = fallbacks.length
      ? fallbacks.map((p) => resolve(parsePlacement(p)))
      : [attempt(OPPOSITE[chosen.side], chosen.align)];
    chosen = others.find((c) => c.over <= 0) || roomiest([chosen].concat(others));
  }

  const { side, align } = chosen;
  let { x, y } = chosen;

  if (shift) {
    if (isVertical(side)) x = clamp(x, bounds.left, bounds.right - tip.width);
    else y = clamp(y, bounds.top, bounds.bottom - tip.height);
  }

  // The arrow tracks the anchor's centre, clamped so it stays on the tooltip's
  // edge and does not poke past the rounded corners.
  let arrow = null;
  if (arrowSize) {
    const half = arrowSize / 2;
    const inset = arrowSize + 2;
    if (isVertical(side)) {
      const centre = anchor.left + anchor.width / 2 - x;
      arrow = {
        axis: "x",
        offset: clamp(centre - half, inset, Math.max(inset, tip.width - inset - arrowSize)),
      };
    } else {
      const centre = anchor.top + anchor.height / 2 - y;
      arrow = {
        axis: "y",
        offset: clamp(centre - half, inset, Math.max(inset, tip.height - inset - arrowSize)),
      };
    }
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    side,
    align,
    /** True when the tooltip ended up somewhere other than requested. */
    flipped: requested.side !== "auto" && side !== requested.side,
    arrow,
  };
}

/**
 * Is the anchor still visible, both in the viewport and inside every ancestor
 * that clips it? A tooltip left floating over a trigger that has scrolled out
 * of a panel looks like a bug.
 */
export function anchorIsVisible(anchorEl, clippers = []) {
  const rect = anchorEl.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const view = { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };
  return [view]
    .concat(clippers.map((el) => el.getBoundingClientRect()))
    .every(
      (box) =>
        rect.bottom > box.top &&
        rect.right > box.left &&
        rect.top < box.bottom &&
        rect.left < box.right
    );
}
