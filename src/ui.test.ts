// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initUi } from "./ui";

/** Minimal canvas 2D context — enough for the chart renderers to run headless. */
function stubCanvas(): void {
  const ctx = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "measureText") {
          return () => ({ width: 0 });
        }
        if (prop === "canvas") {
          return undefined;
        }
        return () => undefined;
      },
      set() {
        return true;
      }
    }
  );
  // happy-dom canvases have no real 2D context; hand the renderers a no-op one.
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx) as unknown as HTMLCanvasElement["getContext"];
}

function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (predicate()) {
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        reject(new Error("waitFor timed out"));
      } else {
        setTimeout(tick, 10);
      }
    };
    tick();
  });
}

describe("initUi integration", () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div>';
    stubCanvas();
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear()
    });
    window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
      setTimeout(() => cb(Date.now()), 0)) as unknown as typeof window.requestAnimationFrame;
    window.requestIdleCallback = ((cb: (deadline: IdleDeadline) => void) =>
      setTimeout(
        () => cb({ didTimeout: false, timeRemaining: () => 50 } as IdleDeadline),
        0
      )) as unknown as typeof window.requestIdleCallback;
    // Fire the lazy-load observer immediately so panels run during the test.
    class ImmediateIO {
      private readonly cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe(el: Element): void {
        this.cb(
          [{ isIntersecting: true, target: el } as unknown as IntersectionObserverEntry],
          this as unknown as IntersectionObserver
        );
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    window.IntersectionObserver = ImmediateIO as unknown as typeof IntersectionObserver;
    // Reduced motion makes the mechanism animations finish at once. With real
    // timers still pending, a step could fire after the test environment is
    // gone ("window is not defined"). The browser suite tests the animations.
    window.matchMedia = ((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false
    })) as unknown as typeof window.matchMedia;
  });

  it("renders the shell and wires every panel without throwing on missing elements", () => {
    expect(() => initUi()).not.toThrow();
    // All panels and their new verdict/table containers must exist.
    for (const id of [
      "strcmp-verdict",
      "strcmp-table",
      "strcmp-sweep",
      "strcmp-mech",
      "strcmp-modeled",
      "hmac-verdict",
      "hmac-table",
      "rsa-verdict",
      "rsa-table",
      "rsa-mech",
      "cache-verdict",
      "cache-table"
    ]) {
      expect(document.getElementById(id), id).not.toBeNull();
    }
    // The deterministic compare animation must render byte cells for the guess.
    const guessCells = document.querySelectorAll("#strcmp-mech [data-role=guess-row] .mech-cell");
    expect(guessCells.length).toBeGreaterThan(0);
    // The RSA bit-schedule animation must render exponent bit cells.
    const bitCells = document.querySelectorAll("#rsa-mech [data-role=bit-row] .mech-bit");
    expect(bitCells.length).toBeGreaterThan(0);
  });

  it("runs the string panel end-to-end: chart data table and a verdict are produced", async () => {
    initUi();
    await waitFor(() => Boolean(document.querySelector("#strcmp-table table")));

    const table = document.querySelector("#strcmp-table table");
    expect(table).not.toBeNull();
    expect(table?.querySelectorAll("tbody tr").length).toBeGreaterThan(0);

    const verdict = document.getElementById("strcmp-verdict");
    expect(verdict?.textContent?.length ?? 0).toBeGreaterThan(0);
    expect(verdict?.className).toContain("verdict--");
  });

  // Dark is the only theme. It is pinned in index.html — `<html data-theme="dark">`
  // plus a boot script that writes the literal before first paint — so the UI must
  // render no theme control and must not touch the pinned theme, the stored 'theme'
  // key, or the theme-color meta. This used to be the opposite test: it clicked a
  // `#theme-toggle` the shell rendered and asserted the theme flipped. That toggle
  // was only ever invisible because of one `display: none` rule in the shared
  // header's inline styles, and it has been deleted.
  it("renders no theme control and leaves the pinned theme untouched", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#1e232b" />';
    document.documentElement.setAttribute("data-theme", "dark");
    initUi();
    expect(
      document.querySelector("#theme-toggle, #themeToggle, .theme-toggle, .theme-toggle-btn, [data-theme-toggle]")
    ).toBeNull();
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("theme")).toBeNull();
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#1e232b");
  });
});
