/**
 * Liquid glass without React.
 *
 * The same material as `LiquidGlass` (edge refraction through an SVG filter, continuous
 * corners, the shared pointer light and the stylesheet's rim and sheen), applied to
 * elements that already exist: static pages, Astro or Svelte markup, a canvas overlay.
 *
 *   import { glassRoot, glass } from "liquid-glass-components/dom";
 *   import "liquid-glass-components/styles.css";
 *
 *   const root = glassRoot(document.body, { mode: "dark" });
 *   glass(document.querySelector("button")!, { radius: "pill", interactive: true });
 *
 * `glassRoot` plays the part of `GlassProvider` and `glass` the part of `LiquidGlass`. The
 * filters live in one hidden `<svg>` per root rather than inside each surface, so a
 * surface's own content can be replaced (for example with `textContent`) without losing
 * its glass.
 */
import { cornerGeometry, supportsCornerShape, type CornerRadius } from "./core/corners";
import { enableLight, registerSurface } from "./core/light";
import { displacementMap, supportsRefraction } from "./core/refraction";
import {
  GLASS_DEFAULTS,
  GLASS_PRESETS,
  REFRACTION,
  effectiveChroma,
  type GlassMode,
  type GlassPresetName,
  type GlassSettings,
} from "./core/settings";

export { supportsCornerShape, supportsRefraction };
export type { CornerRadius, GlassMode, GlassPresetName, GlassSettings };

const SVG = "http://www.w3.org/2000/svg";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export interface GlassRootOptions {
  /** Starting point for the settings. Defaults to `crystal`. */
  preset?: GlassPresetName;
  /** Overrides on top of the preset. */
  settings?: Partial<GlassSettings>;
  /** Color scheme. `auto` follows `prefers-color-scheme`. Defaults to `auto`. */
  mode?: GlassMode;
  /** Accent color used by tinted surfaces. Any CSS color. */
  accent?: string;
}

export interface GlassRoot {
  /** The root element (it carries the `lg-root` class). */
  readonly element: HTMLElement;
  /** The resolved settings, color scheme included. */
  readonly settings: Readonly<GlassSettings & { mode: "light" | "dark" }>;
  /** Changes options; every surface under the root is redrawn. Omitted options keep their value. */
  update(options: GlassRootOptions): void;
  /** Removes the root's class, variables, filters and listeners. Surfaces under it are destroyed first. */
  destroy(): void;
}

export interface GlassOptions {
  /** Corner radius in pixels, or `"pill"` for a capsule. Defaults to 24. */
  radius?: CornerRadius;
  /** Width of the refracting band along the edge in pixels. Defaults to a fraction of the surface size. */
  bezel?: number;
  /** Multiplier for the refraction strength set on the root. Defaults to 1. */
  strength?: number;
  /** Lens mode: stronger refraction for small surfaces that magnify what is behind them. */
  magnify?: boolean;
  /** Pointer cursor and press feedback (the rim brightens while pressed). */
  interactive?: boolean;
  /** Surface color, replacing the default tint. Any CSS color. */
  tint?: string;
  /** 0 has no drop shadow, 2 is for dialogs and menus. Defaults to 1. */
  elevation?: 0 | 1 | 2;
  /** Backdrop blur in pixels, replacing the root setting. */
  blur?: number;
  /** When false the shared light does not fall on this surface. Defaults to true. */
  lit?: boolean;
  /** `regular` is a denser variant for surfaces that carry text. Defaults to `clear`. */
  material?: "clear" | "regular";
  /** Overrides the corner shape from the root settings. */
  corners?: "continuous" | "circular";
}

export interface GlassSurface {
  readonly element: HTMLElement;
  /** Changes options and redraws. Omitted options keep their value. */
  update(options: GlassOptions): void;
  /** Redraws now, for example after a change the size observer cannot see. */
  refresh(): void;
  /** Removes the glass: class, attributes, styles, filter and light. The element itself stays. */
  destroy(): void;
}

interface RootState {
  root: GlassRoot;
  defs: SVGSVGElement;
  surfaces: Set<SurfaceState>;
}

interface SurfaceState {
  surface: GlassSurface;
  render(): void;
}

const roots = new WeakMap<Element, RootState>();
let ids = 0;

function rootOf(el: HTMLElement): RootState | undefined {
  for (let n: HTMLElement | null = el; n; n = n.parentElement) {
    const state = roots.get(n);
    if (state) return state;
  }
  return undefined;
}

/**
 * Makes `element` the root of a glass tree: it supplies the settings, the color scheme and
 * the shared light to every surface created below it with `glass()`.
 */
export function glassRoot(element: HTMLElement, options: GlassRootOptions = {}): GlassRoot {
  if (roots.has(element)) throw new Error("glassRoot(): this element is already a glass root");
  const query = typeof window !== "undefined" ? window.matchMedia?.(DARK_QUERY) : undefined;
  let opts: GlassRootOptions = { ...options };
  let settings = resolve(opts);
  let stopLight: (() => void) | undefined;

  const defs = document.createElementNS(SVG, "svg");
  defs.setAttribute("aria-hidden", "true");
  defs.setAttribute("width", "0");
  defs.setAttribute("height", "0");
  defs.setAttribute("class", "lg-filter");
  element.appendChild(defs);
  element.classList.add("lg-root");

  function resolve(o: GlassRootOptions) {
    const mode = o.mode ?? "auto";
    return {
      ...GLASS_DEFAULTS,
      ...GLASS_PRESETS[o.preset ?? "crystal"],
      ...o.settings,
      mode: (mode === "auto" ? (query?.matches ? "dark" : "light") : mode) as "light" | "dark",
    };
  }

  function apply() {
    const s = settings;
    element.dataset.mode = s.mode;
    element.style.setProperty("--lg-clear", String(s.transparency / 100));
    element.style.setProperty("--lg-blur", `${s.blur}px`);
    element.style.setProperty("--lg-sat", `${s.saturation}%`);
    element.style.setProperty("--lg-specular", String(s.specular / 100));
    if (opts.accent) element.style.setProperty("--lg-accent", opts.accent);
    else element.style.removeProperty("--lg-accent");
    if (s.dynamicLight && !stopLight) stopLight = enableLight();
    if (!s.dynamicLight && stopLight) {
      stopLight();
      stopLight = undefined;
    }
  }

  const onScheme = () => {
    if ((opts.mode ?? "auto") !== "auto") return;
    settings = resolve(opts);
    apply();
  };
  query?.addEventListener("change", onScheme);

  const state: RootState = {
    defs,
    surfaces: new Set(),
    root: {
      element,
      get settings() {
        return settings;
      },
      update(next) {
        opts = { ...opts, ...next };
        settings = resolve(opts);
        apply();
        state.surfaces.forEach((s) => s.render());
      },
      destroy() {
        [...state.surfaces].forEach((s) => s.surface.destroy());
        query?.removeEventListener("change", onScheme);
        stopLight?.();
        stopLight = undefined;
        defs.remove();
        element.classList.remove("lg-root");
        delete element.dataset.mode;
        for (const v of ["--lg-clear", "--lg-blur", "--lg-sat", "--lg-specular", "--lg-accent"]) {
          element.style.removeProperty(v);
        }
        roots.delete(element);
      },
    },
  };
  roots.set(element, state);
  apply();
  return state.root;
}

/**
 * Turns `element` into a glass surface. It must be inside an element passed to
 * `glassRoot()`. Size changes are followed automatically.
 */
export function glass(element: HTMLElement, options: GlassOptions = {}): GlassSurface {
  const host = rootOf(element);
  if (!host) throw new Error("glass(): the element needs an ancestor made with glassRoot()");
  if (element.classList.contains("lg-surface")) throw new Error("glass(): this element is already glass");

  let opts: GlassOptions = { ...options };
  let size: { w: number; h: number } | null = null;
  let unlight: (() => void) | undefined;
  const filterId = `lgd${++ids}`;
  let filter: SVGFilterElement | null = null;
  const canRefract = supportsRefraction();
  const canShape = supportsCornerShape();
  // Glass inside glass draws without refraction: Chromium turns it gray (see nested.ts)
  const nested = !!element.parentElement?.closest(".lg-surface");

  element.classList.add("lg-surface");

  const measure = () => {
    const w = element.offsetWidth;
    const h = element.offsetHeight;
    if (size && size.w === w && size.h === h) return;
    size = { w, h };
    render();
  };
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
  ro?.observe(element);

  const press = (on: boolean) => () => {
    element.style.setProperty("--lg-lift", on ? "1" : "0");
    if (on) element.dataset.pressed = "";
    else delete element.dataset.pressed;
  };
  const down = press(true);
  const up = press(false);

  function render() {
    const s = host!.root.settings;
    const radius = opts.radius ?? 24;
    const strength = opts.strength ?? 1;
    const lit = opts.lit ?? true;
    const continuous = canShape && (opts.corners ?? s.corners) === "continuous";
    // an element not laid out yet (display: none) has no size: no clamp until it has one
    const half = size && size.w > 0 && size.h > 0 ? Math.min(size.w, size.h) / 2 : Infinity;
    const corner = cornerGeometry(radius, half, continuous);

    element.dataset.elevation = String(opts.elevation ?? 1);
    toggle("regular", opts.material === "regular" && s.regularMaterial);
    toggle("interactive", !!opts.interactive);
    if (lit) delete element.dataset.lit;
    else element.dataset.lit = "false";

    element.style.borderRadius = `${corner.r}px`;
    if (corner.k !== 1) element.style.setProperty("corner-shape", `superellipse(${corner.k.toFixed(3)})`);
    else element.style.removeProperty("corner-shape");
    if (opts.blur != null) element.style.setProperty("--lg-surface-blur", `${opts.blur}px`);
    else element.style.removeProperty("--lg-surface-blur");
    element.style.backgroundColor = opts.tint ?? "";

    if (lit && !unlight) unlight = registerSurface(element);
    if (!lit && unlight) {
      unlight();
      unlight = undefined;
    }

    element.removeEventListener("pointerdown", down);
    if (opts.interactive) element.addEventListener("pointerdown", down);

    // Refraction: a displacement map built for this exact size and corner
    const refract =
      canRefract && !nested && s.refraction > 0 && strength > 0 && size && size.w > 1 && size.h > 1;
    const band = size ? (opts.bezel ?? Math.max(6, Math.min(22, Math.min(size.w, size.h) * 0.32))) : 0;
    const map = refract ? displacementMap(size!.w, size!.h, corner.r, band, corner.k) : "";
    if (!map) {
      filter?.remove();
      filter = null;
      element.style.removeProperty("backdrop-filter");
      return;
    }
    // Always negative: the edge samples from inside the surface (see LiquidGlass)
    const scale =
      -(s.refraction / 100) * band * 2 * (opts.magnify ? REFRACTION.lensGain : REFRACTION.gain) * strength;
    const chroma = effectiveChroma(scale, (s.chroma / 100) * REFRACTION.chroma);
    filter?.remove();
    filter = buildFilter(filterId, size!.w, size!.h, map, scale, chroma);
    host!.defs.appendChild(filter);
    element.style.setProperty(
      "backdrop-filter",
      `blur(var(--lg-surface-blur)) url(#${filterId}) saturate(var(--lg-sat))`,
    );
  }

  function toggle(name: string, on: boolean) {
    if (on) element.dataset[name] = "";
    else delete element.dataset[name];
  }

  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);

  const state: SurfaceState = {
    render,
    surface: {
      element,
      update(next) {
        opts = { ...opts, ...next };
        render();
      },
      refresh() {
        size = null;
        measure();
      },
      destroy() {
        ro?.disconnect();
        unlight?.();
        filter?.remove();
        element.removeEventListener("pointerdown", down);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        element.classList.remove("lg-surface");
        for (const a of ["elevation", "regular", "interactive", "lit", "pressed"]) delete element.dataset[a];
        for (const p of [
          "border-radius",
          "corner-shape",
          "--lg-surface-blur",
          "background-color",
          "backdrop-filter",
          "--lg-lift",
        ]) {
          element.style.removeProperty(p);
        }
        host!.surfaces.delete(state);
      },
    },
  };
  host.surfaces.add(state);
  measure();
  return state.surface;
}

/** `glass()` for every element matching `selector` under `scope`. */
export function glassAll(
  selector: string,
  options: GlassOptions = {},
  scope: ParentNode = document,
): GlassSurface[] {
  return [...scope.querySelectorAll<HTMLElement>(selector)].map((el) => glass(el, options));
}

/** The refraction filter: the same primitives as `DisplacementPrimitives`, built with the DOM. */
function buildFilter(
  id: string,
  w: number,
  h: number,
  map: string,
  scale: number,
  chroma: number,
): SVGFilterElement {
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
    const node = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const filter = el("filter", {
    id,
    x: 0,
    y: 0,
    width: w,
    height: h,
    filterUnits: "userSpaceOnUse",
    primitiveUnits: "userSpaceOnUse",
    "color-interpolation-filters": "sRGB",
  });
  filter.appendChild(
    el("feImage", { href: map, x: 0, y: 0, width: w, height: h, preserveAspectRatio: "none", result: "map" }),
  );
  const displace = (k: number, result?: string) =>
    el("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "map",
      scale: scale * k,
      xChannelSelector: "R",
      yChannelSelector: "G",
      ...(result && { result }),
    });
  if (chroma <= 0.001) {
    filter.appendChild(displace(1));
    return filter;
  }
  const channel = [
    "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
    "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
    "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
  ];
  ["r", "g", "b"].forEach((c, i) => {
    filter.appendChild(displace(1 + chroma * i, `d${c}`));
    filter.appendChild(el("feColorMatrix", { in: `d${c}`, type: "matrix", values: channel[i], result: c }));
  });
  filter.appendChild(el("feBlend", { in: "r", in2: "g", mode: "screen", result: "rg" }));
  filter.appendChild(el("feBlend", { in: "rg", in2: "b", mode: "screen" }));
  return filter;
}
