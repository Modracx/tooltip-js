/*!
 * tooltip-js — type definitions
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */

export type Side = "top" | "bottom" | "left" | "right";
export type Alignment = "start" | "center" | "end";
export type Placement = Side | `${Side}-${Alignment}`;
export type TriggerName = "hover" | "focus" | "click" | "manual";

export type Content =
  | string
  | Element
  | ((trigger: HTMLElement) => string | Element | null)
  | null;

export interface TooltipOptions {
  /** Text, HTML, an Element, or a function given the trigger. Falls back to
   *  the trigger's `title` attribute. */
  content?: Content;
  /** Treat string content as HTML rather than text. Default false. */
  html?: boolean;
  /** Default "top". */
  placement?: Placement;
  /** Px between trigger and tooltip, arrow included. Default 8. */
  offset?: number;
  /** Keep this far from the viewport edge, in px. Default 8. */
  padding?: number;
  /** Flip to the opposite side when there is no room. Default true. */
  flip?: boolean;
  /** Slide along the cross axis to stay on screen. Default true. */
  shift?: boolean;
  /** Arrow size in px. `0` removes it. Default 8. */
  arrow?: number;
  /** Fade duration in ms. Default 140. */
  animation?: number;
  /** Extra class on the tooltip element. */
  className?: string | null;
  /** Skip the built-in look entirely. Default false. */
  unstyled?: boolean;
  /** Max width in px. Default 260. */
  maxWidth?: number;
  /** Where the tooltip is appended. Default document.body. */
  appendTo?: HTMLElement | null;
  /** "tooltip", or "dialog" for an interactive popover. Default "tooltip". */
  role?: "tooltip" | "dialog";
  /** Constrain to this element's box instead of the viewport. */
  boundary?: HTMLElement | null;
  /** Default 2147482000. */
  zIndex?: number;
}

export interface TriggerOptions {
  /** Default ["hover", "focus"]. */
  trigger?: TriggerName | TriggerName[] | string;
  /** Ms before showing/hiding. A number sets both. Default 80 each. */
  delay?: number | { show?: number; hide?: number };
  /** Let the pointer move into the tooltip. Default false. */
  interactive?: boolean;
  /** Grace period to cross the gap, in ms. Default 90. */
  interactiveDebounce?: number;
  /** Escape hides it. Default true. */
  closeOnEscape?: boolean;
  /** Outside click hides it. Click triggers only. Default true. */
  closeOnOutsideClick?: boolean;
  /** Hide on scroll instead of following. Default false. */
  hideOnScroll?: boolean;
}

export type Options = TooltipOptions & TriggerOptions;

export interface PositionResult {
  x: number;
  y: number;
  side: Side;
  align: Alignment;
  /** True when it ended up somewhere other than requested. */
  flipped: boolean;
  arrow: { axis: "x" | "y"; offset: number } | null;
}

export type TooltipEvent = "show" | "hide" | "position";

export interface TooltipController {
  readonly trigger: HTMLElement;
  readonly settings: Required<Options>;
  /** The tooltip's DOM id, used for aria-describedby / aria-controls. */
  readonly id: string;
  /** The tooltip element, or null before it has ever been shown. */
  readonly element: HTMLElement | null;
  readonly isVisible: boolean;

  show(): TooltipController;
  hide(immediate?: boolean): TooltipController;
  toggle(): TooltipController;
  setContent(content: Content): TooltipController;
  setPlacement(placement: Placement): TooltipController;
  /** Re-measure and re-place. */
  update(): TooltipController;
  on(event: TooltipEvent, fn: (payload: any) => void): () => void;
  destroy(): void;
}

export declare const tooltipDefaults: Required<TooltipOptions>;
export declare const triggerDefaults: Required<TriggerOptions>;
export declare const defaults: Required<Options>;

export declare function create(
  trigger: HTMLElement,
  options?: Options
): TooltipController;
export declare function clear(trigger: HTMLElement): void;

export declare function createTooltip(
  trigger: HTMLElement,
  options?: TooltipOptions
): TooltipController;
export declare function clearTooltip(trigger: HTMLElement): void;
export declare function getTooltip(
  trigger: HTMLElement
): TooltipController | null;

export declare function attachTriggers(
  controller: TooltipController,
  options?: TriggerOptions
): () => void;

/** One handler for many triggers; instances are created on first use. */
export declare function delegate(
  root: HTMLElement | Document | null,
  selector: string,
  options?: Options
): () => void;

export declare function computePosition(
  anchor: DOMRect | { top: number; left: number; right: number; bottom: number; width: number; height: number },
  tip: { width: number; height: number },
  options?: {
    placement?: Placement;
    offset?: number;
    padding?: number;
    flip?: boolean;
    shift?: boolean;
    arrowSize?: number;
    boundary?: { top: number; left: number; right: number; bottom: number } | null;
  }
): PositionResult;

export declare function parsePlacement(placement: Placement): {
  side: Side;
  align: Alignment;
};

export declare function prefersReducedMotion(): boolean;
export declare const AUTO_SELECTOR: string;
export declare function readTooltipOptions(el: Element): Options;
export declare function autoInit(root?: ParentNode): TooltipController[];

declare const Tooltip: {
  create: typeof create;
  clear: typeof clear;
  get: typeof getTooltip;
  autoInit: typeof autoInit;
  delegate: typeof delegate;
  defaults: Required<Options>;
  createTooltip: typeof createTooltip;
  clearTooltip: typeof clearTooltip;
  attachTriggers: typeof attachTriggers;
  computePosition: typeof computePosition;
  prefersReducedMotion: typeof prefersReducedMotion;
  readTooltipOptions: typeof readTooltipOptions;
};

export default Tooltip;
