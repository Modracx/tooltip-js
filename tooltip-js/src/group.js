/*!
 * tooltip-js/group — one open at a time, no delay between neighbours
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

/** How long after closing a group still counts as in use, in ms. */
const WARM_MS = 300;

/** name -> { open, closedAt } */
const groups = new Map();

/** Make `controller` the open member, closing whichever one was. */
export function openInGroup(name, controller) {
  if (!name) return;
  const previous = groups.get(name);
  groups.set(name, { open: controller, closedAt: 0 });
  if (previous && previous.open && previous.open !== controller) {
    previous.open.hide(true);
  }
}

export function closeInGroup(name, controller) {
  const group = name && groups.get(name);
  // A member closed because another opened must not clear the newcomer.
  if (!group || group.open !== controller) return;
  groups.set(name, { open: null, closedAt: Date.now() });
}

/** Has a member just been showing? Then the next one should not make them wait. */
export function groupIsWarm(name) {
  const group = name && groups.get(name);
  return !!group && (!!group.open || Date.now() - group.closedAt < WARM_MS);
}
