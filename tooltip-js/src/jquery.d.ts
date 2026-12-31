/*!
 * tooltip-js/jquery — type definitions
 * Kenneth D'silva (Modracx), Copyright (c) 2026
 * Licensed under the MIT License – https://opensource.org/licenses/MIT
 */
import type Tooltip from "./index.js";
import type { Content, Options, Placement, TooltipController } from "./index.js";

declare global {
  interface JQuery {
    Tooltip(method: "create", options?: Options): JQuery;
    Tooltip(method: "clear" | "destroy" | "show" | "hide" | "toggle" | "update"): JQuery;
    Tooltip(method: "setContent", content: Content): JQuery;
    Tooltip(method: "setPlacement", placement: Placement): JQuery;
    Tooltip(method: "setOptions", options: Options): JQuery;
    Tooltip(method: "get"): TooltipController | null;
    Tooltip(method: "isVisible"): boolean;
  }
  interface JQueryStatic {
    Tooltip: typeof Tooltip;
  }
}

export declare function registerTooltipPlugin<T>($: T): T;
export default registerTooltipPlugin;
