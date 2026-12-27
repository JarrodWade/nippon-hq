import { afterEach, expect, it, vi } from "vitest";
import { jumpTo } from "../src/components/DateStrip";
import { enterModal } from "../src/components/modal-stack";

afterEach(() => vi.unstubAllGlobals());

it("lets only the top modal own focus and keeps the page locked across nested close", () => {
  const body = { style: { overflow: "auto" } };
  vi.stubGlobal("document", { body });
  const opener = { focus: vi.fn(), isConnected: true } as unknown as HTMLElement;
  const ticket = { focus: vi.fn(), isConnected: true } as unknown as HTMLElement;
  const sheet = { isConnected: true, contains: (el: HTMLElement) => el === ticket } as unknown as HTMLElement;
  const preview = { contains: () => false } as unknown as HTMLElement;
  const outer = enterModal(sheet, opener);
  const inner = enterModal(preview, ticket);
  expect(outer.isTop()).toBe(false);
  expect(inner.isTop()).toBe(true);
  inner.leave();
  expect(outer.isTop()).toBe(true);
  expect(body.style.overflow).toBe("hidden");
  expect(ticket.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(opener.focus).not.toHaveBeenCalled();
  outer.leave();
  expect(opener.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(body.style.overflow).toBe("auto");
});

it("handles child-first mounting and parent-first unmounting", () => {
  const body = { style: { overflow: "" } };
  vi.stubGlobal("document", { body });
  const source = { focus: vi.fn(), isConnected: false } as unknown as HTMLElement;
  const preview = { contains: () => false } as unknown as HTMLElement;
  const sheet = { contains: (el: HTMLElement) => el === preview } as unknown as HTMLElement;
  const inner = enterModal(preview, source);
  const outer = enterModal(sheet, source);
  expect(inner.isTop()).toBe(true);
  outer.leave();
  expect(body.style.overflow).toBe("hidden");
  inner.leave();
  expect(body.style.overflow).toBe("");
  expect(source.focus).not.toHaveBeenCalled();
});

it.each([["journey", "h1"], ["backlog", "h2"], ["days-section", "[data-trip-day]"]])(
  "moves focus to %s and applies the sticky strip offset once", (id, selector) => {
    const focus = vi.fn(), scrollTo = vi.fn();
    const target = {
      querySelector: (key: string) => key === selector ? { focus } : null,
      getBoundingClientRect: () => ({ top: 300 }),
    };
    vi.stubGlobal("document", { getElementById: (key: string) => key === id ? target : { offsetHeight: 50 } });
    vi.stubGlobal("window", { scrollY: 125, scrollTo, matchMedia: () => ({ matches: true }) });
    vi.stubGlobal("getComputedStyle", () => ({ top: "25px" }));
    jumpTo(id);
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 350, behavior: "instant" });
  },
);
