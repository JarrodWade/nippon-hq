import { afterEach, describe, expect, it, vi } from "vitest";
import { requestRoundedLocationWhenPossible } from "../src/components/location";

const position = { coords: { latitude: 35.68123, longitude: 139.76712 } } as GeolocationPosition;

afterEach(() => vi.unstubAllGlobals());

describe("location lookup", () => {
  it("ignores a successful callback after an explicit choice aborts the request", async () => {
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    const request = new AbortController();
    const result = requestRoundedLocationWhenPossible({ signal: request.signal });
    const check = expect(result).rejects.toMatchObject({ name: "AbortError" });

    request.abort();
    getCurrentPosition.mock.calls[0]![0](position);

    await check;
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it("removes the pointer retry when a pending lookup is aborted", async () => {
    const browser = new EventTarget();
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>((_, fail) => {
      fail?.({ code: 2 } as GeolocationPositionError);
    });
    vi.stubGlobal("window", browser);
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    const request = new AbortController();
    const result = requestRoundedLocationWhenPossible({ signal: request.signal });
    const check = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve();

    request.abort();
    browser.dispatchEvent(new Event("pointerdown"));

    await check;
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
  });

  it("still retries an active lookup on the next pointer press", async () => {
    const browser = new EventTarget();
    const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>()
      .mockImplementationOnce((_, fail) => fail?.({ code: 2 } as GeolocationPositionError))
      .mockImplementationOnce((success) => success(position));
    vi.stubGlobal("window", browser);
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    const result = requestRoundedLocationWhenPossible();
    await Promise.resolve();

    browser.dispatchEvent(new Event("pointerdown"));

    await expect(result).resolves.toEqual({ latitude: 35.68, longitude: 139.77 });
  });
});
