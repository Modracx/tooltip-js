# tooltip-js

Tooltips and popovers for the web — twelve placements with flip-and-shift
collision handling, hover/focus/click/manual triggers, interactive popovers,
delegation and proper ARIA. Zero dependencies.

Three ways to use it, one engine behind all three.

---

## Repository layout

| Path | What it is |
| --- | --- |
| `tooltip-js/` | The npm package — ES modules, TypeScript types, demos. The source of truth. |
| `vanilla/` | Standalone `<script>` build. Attaches `window.Tooltip`. |
| `jquery/` | Standalone `<script>` build. Registers `$.fn.Tooltip`. |
| `build.mjs` | Generates both standalone builds from `tooltip-js/src`. |

The two standalone builds are **generated** — edit `tooltip-js/src` and run
`node build.mjs`, never edit them by hand.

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
  content: null,          // string, Element, function, or the title attribute
  html: false,
  placement: "top",       // side + optional -start / -end
  offset: 8,
  padding: 8,             // minimum distance from the viewport edge
  flip: true,
  shift: true,
  arrow: 8,               // 0 removes it
  animation: 140,
  className: null,
  unstyled: false,
  maxWidth: 260,
  role: "tooltip",        // or "dialog" for a popover
  boundary: null,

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
t.destroy();            // restores the trigger's attributes exactly

t.isVisible; t.element; t.id;

t.on("position", ({ side, flipped }) => { /* ... */ });
```

Full API, styling hooks and accessibility notes are in
[`tooltip-js/README.md`](tooltip-js/README.md).

---

## How placement is corrected

1. **Flip** to the opposite side if the requested one overflows — but only if
   the opposite is genuinely roomier, or a tooltip taller than the viewport
   would flap back and forth on every reposition.
2. **Shift** along the cross axis until it is on screen, respecting `padding`.
3. **Point the arrow** at the *trigger's* centre, which after shifting is no
   longer the tooltip's centre.

The tooltip is `position: fixed` on `document.body`, so no `overflow: hidden`
ancestor can clip it. It follows every scrollable ancestor, coalesced to one
reposition per frame, and hides when the trigger scrolls out of view.

---

## Delegation

For many triggers, one handler beats an instance each:

```js
Tooltip.delegate(document.body, "[data-tip]", {
  content: (el) => el.dataset.tip,
});
```

Instances are created on first hover or focus. Elements added later are picked
up with no re-scan.

---

## Try it

```bash
python3 -m http.server 8000
```

- `vanilla/index-vanilla-js-test.html` — standalone build
- `jquery/index-jquery-test.html` — standalone build
- `tooltip-js/demo/vanilla.html` — ES modules, straight from `src/`
- `tooltip-js/demo/jquery.html` — ES modules, plugin entry point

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

## Building

```bash
node build.mjs
```

---

## Developer

Built by **Kenneth D'silva** — [modracx.com](https://modracx.com/)

---

## License

MIT © Kenneth D'silva (Modracx)
