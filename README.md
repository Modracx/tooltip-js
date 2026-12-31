# tooltip-js

Tooltips and popovers for the web — twelve placements with flip-and-shift
collision handling, automatic placement, groups, themes, async content,
interactive popovers, delegation and proper ARIA. Zero dependencies.

Three separate versions: vanilla JS, jQuery and an npm package.

---

## Repository layout

| Path | What it is |
| --- | --- |
| `tooltip-js/` | The npm package — ES modules, TypeScript types. |
| `vanilla/` | Standalone `<script>` file. Attaches `window.Tooltip`. |
| `jquery/` | Standalone `<script>` file. Registers `$.fn.Tooltip`. |
| `demo/` | Interactive demo page. Runs from `tooltip-js/src`. |

The three versions are independent: each folder works on its own, with no build
step. A change to one has to be made in the others by hand.

---

## Install

### npm

```bash
npm install @modracx/tooltip-js
```

```js
import Tooltip from "@modracx/tooltip-js";

Tooltip.create(document.querySelector("#save"), {
  content: "Saves without closing the editor",
  placement: "top",
});
```

### No JavaScript at all

```html
<button data-tooltip="Saves without closing the editor">Save</button>
<button data-tooltip="On the right" data-tooltip-placement="right">Copy</button>

<script src="vanilla/tooltip-vanilla.js"></script>
```

A plain string in `data-tooltip` is the content; a JSON object is the options.
Individual `data-tooltip-*` attributes override either.

### jQuery, script tag

```html
<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>
<script src="jquery/tooltip-jquery.js"></script>
<script>
  $("#save").Tooltip("create", { content: "Saved", placement: "top" });
</script>
```

---

## Options

```js
Tooltip.create(el, {
  // tooltip
  content: null,          // string, Element, promise, function, or the title attribute
  loading: "Loading…",    // while a promise is pending
  loadError: "Could not load this.",
  cacheContent: true,
  html: false,
  placement: "top",       // side or "auto" + optional -start / -end
  offset: 8,
  padding: 8,             // minimum distance from the viewport edge
  flip: true,
  fallbackPlacements: null, // ["right", "bottom"]
  shift: true,
  arrow: 8,               // 0 removes it
  animation: 140,
  className: null,
  theme: "dark",          // "light" | "auto"
  unstyled: false,
  maxWidth: 260,
  role: "tooltip",        // or "dialog" for a popover
  boundary: null,
  followCursor: false,    // true | "x" | "y"
  group: null,            // same name = one open at a time

  // popovers
  label: null,
  closeButton: false,
  closeLabel: "Close",
  autoFocus: null,

  // triggers
  trigger: ["hover", "focus"],
  delay: { show: 80, hide: 80 },
  interactive: false,     // let the pointer move into the tooltip
  closeOnEscape: true,
  closeOnOutsideClick: true,
  hideOnScroll: false,
});
```

---

## Controlling it

```js
const t = Tooltip.create(el, { content: "Hello" });

t.show(); t.hide(); t.toggle();
t.setContent("Updated");
t.setPlacement("right");
t.setOptions({ theme: "light" });
t.destroy();            // restores the trigger's attributes exactly

t.isVisible; t.element; t.id;

t.on("position", ({ side, flipped }) => { /* ... */ });
t.on("beforeShow", () => false);  // veto; beforeHide works too
```

Full API, styling hooks and accessibility notes are in
[`tooltip-js/README.md`](tooltip-js/README.md).

---

## How placement is corrected

1. **Pick the side.** `"auto"` takes the roomiest. Otherwise flip to a
   `fallbackPlacements` entry, or the opposite side, if the requested one
   overflows — but only if
   the opposite is genuinely roomier, or a tooltip taller than the viewport
   would flap back and forth on every reposition.
2. **Shift** along the cross axis until it is on screen, respecting `padding`.
3. **Point the arrow** at the *trigger's* centre, which after shifting is no
   longer the tooltip's centre.

The tooltip is `position: fixed` on `document.body`, so no `overflow: hidden`
ancestor can clip it. It follows every scrollable ancestor, coalesced to one
reposition per frame, and hides when the trigger scrolls out of view or is
removed.

---

## Delegation

For many triggers, one handler beats an instance each:

```js
Tooltip.delegate(document.body, "[data-tip]", {
  content: (el) => el.dataset.tip,
});
```

Instances are created on first use. Elements added later are picked up with no
re-scan. For `[data-tooltip]` markup, `Tooltip.autoInit(document, { observe: true })`
does the same.

---

## Try it

```bash
python3 -m http.server 8000
```

- `demo/` — interactive demo: change options live and copy the code
- `vanilla/index-vanilla-js-test.html` — standalone file
- `jquery/index-jquery-test.html` — standalone file

---

## Accessibility

Tooltips are wired with `aria-describedby` while visible and unwired on hide,
preserving ids that were already there. Popovers use `aria-expanded` and
`aria-controls` instead. `focus` is a default trigger, so tooltips are not
mouse-only, and it shows with no delay. Escape closes; a popover returns focus
to its trigger. The native `title` is moved out of the way while ours is
attached — so a user is not given two competing descriptions — and restored on
`destroy()`.

A tooltip on a non-focusable element is still invisible to keyboard users. Put
them on buttons and links, or give the trigger a `tabindex`.

---

## Developer

Built by **Kenneth D'silva** — [modracx.com](https://modracx.com/)

---

## License

MIT © Kenneth D'silva (Modracx)
