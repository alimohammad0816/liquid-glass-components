import { afterEach, describe, expect, it, vi } from "vitest";

// jsdom has neither Chromium's SVG backdrop filters nor a 2D canvas: pretend both exist
vi.mock("../src/core/refraction", async (orig) => ({
  ...(await orig<typeof import("../src/core/refraction")>()),
  supportsRefraction: () => true,
  displacementMap: (w: number, h: number) => `data:image/png;base64,${w}x${h}`,
}));

const { glass, glassRoot } = await import("../src/dom");

afterEach(() => {
  document.body.innerHTML = "";
});

const sized = (el: HTMLElement, w: number, h: number) => {
  Object.defineProperty(el, "offsetWidth", { configurable: true, value: w });
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: h });
};

describe("glass refraction", () => {
  it("builds a filter in the root's hidden svg and points the backdrop at it", () => {
    document.body.innerHTML = '<main id="app"><div id="d">text</div></main>';
    const app = document.getElementById("app")!;
    const root = glassRoot(app, { settings: { chroma: 100, refraction: 80 } });
    const d = document.getElementById("d")!;
    sized(d, 200, 60);
    glass(d);
    const filter = app.querySelector("svg.lg-filter filter")!;
    expect(filter).not.toBeNull();
    expect(filter.querySelector("feImage")!.getAttribute("href")).toBe("data:image/png;base64,200x60");
    // dispersion: one displacement per channel
    expect(filter.querySelectorAll("feDisplacementMap")).toHaveLength(3);
    expect(d.style.getPropertyValue("backdrop-filter")).toContain(`url(#${filter.id})`);
    // the surface's own content is untouched
    expect(d.innerHTML).toBe("text");

    root.update({ settings: { refraction: 0 } });
    expect(app.querySelector("filter")).toBeNull();
    expect(d.style.getPropertyValue("backdrop-filter")).toBe("");
    root.destroy();
  });

  it("skips refraction on glass inside glass", () => {
    document.body.innerHTML = '<main id="app"><div id="outer"><span id="inner"></span></div></main>';
    const root = glassRoot(document.getElementById("app")!);
    const outer = document.getElementById("outer")!;
    const inner = document.getElementById("inner")!;
    sized(outer, 300, 200);
    sized(inner, 80, 30);
    glass(outer);
    glass(inner);
    expect(document.querySelectorAll("filter")).toHaveLength(1);
    expect(inner.style.getPropertyValue("backdrop-filter")).toBe("");
    root.destroy();
  });

  it("refresh() rebuilds the map for a new size", () => {
    document.body.innerHTML = '<main id="app"><div id="d"></div></main>';
    const root = glassRoot(document.getElementById("app")!);
    const d = document.getElementById("d")!;
    sized(d, 100, 40);
    const s = glass(d);
    sized(d, 160, 40);
    s.refresh();
    expect(document.querySelector("feImage")!.getAttribute("href")).toContain("160x40");
    expect(document.querySelectorAll("filter")).toHaveLength(1);
    root.destroy();
  });
});
