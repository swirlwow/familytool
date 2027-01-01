import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Minimal browser history: back() and the back button both fire popstate later, as browsers do. */
function fakeWindow() {
  const entries: { state: Record<string, unknown> | null; path: string }[] = [
    { state: null, path: "/home" },
    { state: { __NA: true }, path: "/bills" },
  ];
  let index = 1;
  const listeners: (() => void)[] = [];
  const back = () => { setTimeout(() => { index--; listeners.forEach(run => run()); }, 5); };
  return {
    entries,
    get index() { return index; },
    press: back,
    navigate(path: string) { entries.splice(++index, Infinity, { state: { __NA: true }, path }); },
    window: {
      addEventListener: (_: string, run: () => void) => listeners.push(run),
      location: { get pathname() { return entries[index].path; } },
      history: {
        get state() { return entries[index].state; },
        pushState(state: Record<string, unknown>) { entries.splice(index + 1, Infinity, { state, path: entries[index].path }); index++; },
        back,
      },
    },
  };
}

let browser: ReturnType<typeof fakeWindow>;
let trackOpenModal: typeof import("../src/lib/client/modal-history").trackOpenModal;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  browser = fakeWindow();
  vi.stubGlobal("window", browser.window);
  ({ trackOpenModal } = await import("../src/lib/client/modal-history"));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const settle = () => vi.advanceTimersByTime(50);

it("closes the form on back and stays on the page", () => {
  const leave = vi.fn(() => { release(); return true; });
  const release = trackOpenModal(leave);
  settle();
  expect(browser.index).toBe(2);
  expect(browser.entries[2].state).toMatchObject({ __NA: true });
  browser.press();
  settle();
  expect(leave).toHaveBeenCalledOnce();
  expect(browser.index).toBe(1);
  expect(browser.window.location.pathname).toBe("/bills");
});

it("keeps protecting the form after the person chooses to stay", () => {
  const leave = vi.fn(() => false);
  trackOpenModal(leave);
  settle();
  browser.press();
  settle();
  expect(browser.index).toBe(2);
  browser.press();
  settle();
  expect(leave).toHaveBeenCalledTimes(2);
  expect(browser.window.location.pathname).toBe("/bills");
});

it("removes its entry when the form is saved, so one back press leaves the page", () => {
  const leave = vi.fn(() => true);
  trackOpenModal(leave)();
  settle();
  expect(browser.index).toBe(1);
  const release = trackOpenModal(leave);
  settle();
  release();
  settle();
  expect(browser.index).toBe(1);
  expect(leave).not.toHaveBeenCalled();
});

it("handles one form replacing another, and reopening while its entry is being removed", () => {
  const first = trackOpenModal(() => true);
  settle();
  first();
  const second = trackOpenModal(() => true);
  settle();
  expect(browser.index).toBe(2);
  second();
  vi.advanceTimersByTime(1);
  const leave = vi.fn(() => true);
  trackOpenModal(leave);
  settle();
  expect(browser.index).toBe(2);
  browser.press();
  settle();
  expect(leave).toHaveBeenCalledOnce();
});

it("does not go back after the form's page was left by a link", () => {
  const release = trackOpenModal(() => true);
  settle();
  browser.navigate("/ledger");
  release();
  settle();
  expect(browser.window.location.pathname).toBe("/ledger");
});
