import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { beginJourneyDrag, dragScroll } from "../src/components/journey-drag";

afterEach(() => { vi.unstubAllGlobals(); });

function pointer(type: string, clientY: number, pointerId = 7) {
  return Object.assign(new Event(type), { pointerId, clientY, pointerType: "touch" }) as PointerEvent;
}

function setup() {
  const win = Object.assign(new EventTarget(), { innerHeight: 500, scrollBy: vi.fn() });
  const doc = Object.assign(new EventTarget(), { getElementById: () => null, querySelector: () => null });
  const listen = vi.spyOn(win, "addEventListener");
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  const frame = vi.fn((_cb: FrameRequestCallback) => 42);
  vi.stubGlobal("requestAnimationFrame", frame);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const rows = [0, 1, 2].map(i => ({ getBoundingClientRect: () => ({ top: i * 210, bottom: (i+1) * 210 }) }));
  const list = { querySelectorAll: () => rows } as unknown as HTMLElement;
  const handle = Object.assign(new EventTarget(), {
    setPointerCapture: () => { throw new Error("No capture available"); },
    hasPointerCapture: () => false,
  }) as unknown as HTMLButtonElement;
  const preview = vi.fn(), drop = vi.fn();
  const stop = beginJourneyDrag(pointer("pointerdown", 320), handle, list, 1, preview, drop);
  return { win, doc, listen, handle, preview, drop, frame, stop };
}

it("lets the previous button lose focus and drops only the active pointer once without capture", () => {
  const { listen, win, drop, preview } = setup();
  const blur = listen.mock.calls.find(([name]) => name === "blur");
  expect(blur).toBeDefined();
  expect((blur?.[2] as AddEventListenerOptions).capture).toBeFalsy();
  win.dispatchEvent(pointer("pointermove", 30, 8));
  win.dispatchEvent(pointer("pointerup", 30, 8));
  expect(drop).not.toHaveBeenCalled();
  win.dispatchEvent(pointer("pointermove", 80));
  win.dispatchEvent(pointer("pointerup", 80));
  win.dispatchEvent(pointer("pointerup", 80));
  expect(drop).toHaveBeenCalledExactlyOnceWith(0);
  expect(preview).toHaveBeenLastCalledWith(null);
});

it.each(["pointercancel","lostpointercapture","blur","visibilitychange","pointerdown","Escape","unmount"])(
  "cancels on %s without a save or lingering scroll", name => {
    const { win, doc, handle, drop, frame, stop } = setup();
    win.dispatchEvent(pointer("pointermove", 490));
    frame.mock.calls[0][0](1);
    expect(win.scrollBy).toHaveBeenCalledTimes(1);
    expect(frame).toHaveBeenCalledTimes(2);
    if (name === "unmount") stop();
    else if (name === "Escape") win.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
    else (name === "visibilitychange" ? doc : name === "lostpointercapture" ? handle : win).dispatchEvent(pointer(name, 490));
    win.dispatchEvent(pointer("pointerup", 490));
    expect(drop).not.toHaveBeenCalled();
    expect(cancelAnimationFrame).toHaveBeenCalledWith(42);
  },
);

it("keeps scrolling inside the same day and reserves panning suppression for the handle", () => {
  expect(dragScroll(125,130,750,126,960)).toBe(-4);
  expect(dragScroll(720,130,750,50,740)).toBe(0);
  expect(dragScroll(780,130,750,50,900)).toBe(12);
  expect(dragScroll(360,130,750,50,900)).toBe(0);
  const css = readFileSync("src/app/globals.css", "utf8");
  expect(css).toMatch(/\.journey-order \.journey-handle\s*\{[^}]*touch-action:\s*none/);
});
