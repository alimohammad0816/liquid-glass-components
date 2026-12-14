import { afterEach, describe, expect, it } from "vitest";
import { glass, glassAll, glassRoot, type GlassRoot } from "../src/dom";

let root: GlassRoot | undefined;
afterEach(() => {
  root?.destroy();
  root = undefined;
  document.body.innerHTML = "";
});

const page = (html: string) => {
  document.body.innerHTML = `<main id="app">${html}</main>`;
  return document.getElementById("app")!;
};

describe("glassRoot", () => {
  it("sets the root class, color scheme and setting variables", () => {
    const app = page("");
    root = glassRoot(app, { mode: "dark", preset: "frosted", accent: "#f2b233" });
    expect(app).toHaveClass("lg-root");
    expect(app.dataset.mode).toBe("dark");
    expect(app.style.getPropertyValue("--lg-clear")).toBe("0.34");
    expect(app.style.getPropertyValue("--lg-blur")).toBe("22px");
    expect(app.style.getPropertyValue("--lg-accent")).toBe("#f2b233");
    expect(root.settings.mode).toBe("dark");
  });

  it("resolves auto from the system scheme (light in the test environment)", () => {
    root = glassRoot(page(""));
    expect(root.settings.mode).toBe("light");
  });

  it("updates the scheme and keeps the other options", () => {
    const app = page("");
    root = glassRoot(app, { mode: "dark", settings: { transparency: 50 } });
    root.update({ mode: "light" });
    expect(app.dataset.mode).toBe("light");
    expect(app.style.getPropertyValue("--lg-clear")).toBe("0.5");
  });

  it("refuses an element that is already a root", () => {
    const app = page("");
    root = glassRoot(app);
    expect(() => glassRoot(app)).toThrow(/already a glass root/);
  });

  it("removes everything it added on destroy, surfaces included", () => {
    const app = page('<button id="b">Go</button>');
    root = glassRoot(app, { accent: "red" });
    const b = document.getElementById("b")!;
    glass(b);
    root.destroy();
    root = undefined;
    expect(app).not.toHaveClass("lg-root");
    expect(app.dataset.mode).toBeUndefined();
    expect(app.style.getPropertyValue("--lg-accent")).toBe("");
    expect(app.querySelector("svg")).toBeNull();
    expect(b).not.toHaveClass("lg-surface");
  });
});

describe("glass", () => {
  it("needs a root", () => {
    page('<div id="d"></div>');
    expect(() => glass(document.getElementById("d")!)).toThrow(/glassRoot/);
  });

  it("makes a surface with the requested options", () => {
    root = glassRoot(page('<div id="d">Text</div>'));
    const d = document.getElementById("d")!;
    glass(d, {
      elevation: 2,
      material: "regular",
      interactive: true,
      tint: "rgb(1, 2, 3)",
      blur: 6,
      corners: "circular",
    });
    expect(d).toHaveClass("lg-surface");
    expect(d.dataset.elevation).toBe("2");
    expect(d.dataset.regular).toBe("");
    expect(d.dataset.interactive).toBe("");
    expect(d.style.backgroundColor).toBe("rgb(1, 2, 3)");
    expect(d.style.getPropertyValue("--lg-surface-blur")).toBe("6px");
    expect(d.style.borderRadius).toBe("24px");
  });

  it("follows the regularMaterial setting of the root", () => {
    root = glassRoot(page('<div id="d"></div>'), { settings: { regularMaterial: false } });
    const d = document.getElementById("d")!;
    glass(d, { material: "regular" });
    expect(d.dataset.regular).toBeUndefined();
    root.update({ settings: { regularMaterial: true } });
    expect(d.dataset.regular).toBe("");
  });

  it("marks an unlit surface and brightens the rim while pressed", () => {
    root = glassRoot(page('<button id="b"></button>'));
    const b = document.getElementById("b")!;
    glass(b, { lit: false, interactive: true });
    expect(b.dataset.lit).toBe("false");
    b.dispatchEvent(new Event("pointerdown"));
    expect(b.style.getPropertyValue("--lg-lift")).toBe("1");
    expect(b.dataset.pressed).toBe("");
    window.dispatchEvent(new Event("pointerup"));
    expect(b.style.getPropertyValue("--lg-lift")).toBe("0");
  });

  it("updates and destroys a surface, leaving the element and its content", () => {
    root = glassRoot(page('<div id="d"><b>keep</b></div>'));
    const d = document.getElementById("d")!;
    const s = glass(d, { radius: 10, corners: "circular" });
    s.update({ radius: 4 });
    expect(d.style.borderRadius).toBe("4px");
    s.destroy();
    expect(d).not.toHaveClass("lg-surface");
    expect(d.style.borderRadius).toBe("");
    expect(d.dataset.elevation).toBeUndefined();
    expect(d.innerHTML).toBe("<b>keep</b>");
  });

  it("refuses an element that is already glass", () => {
    root = glassRoot(page('<div id="d"></div>'));
    const d = document.getElementById("d")!;
    glass(d);
    expect(() => glass(d)).toThrow(/already glass/);
  });

  it("glassAll covers every match", () => {
    root = glassRoot(page('<i class="t"></i><i class="t"></i><i></i>'));
    expect(glassAll(".t")).toHaveLength(2);
    expect(document.querySelectorAll(".lg-surface")).toHaveLength(2);
  });
});
