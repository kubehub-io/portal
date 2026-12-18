import { describe, expect, it } from "vitest"
import { isStandaloneWindow, type WindowModeInput } from "@/lib/window-mode"

function input(overrides: Partial<WindowModeInput> = {}): WindowModeInput {
  return {
    opener: null,
    outerHeight: 900,
    innerHeight: 800,
    historyLength: 1,
    desktop: true,
    ...overrides,
  }
}

describe("isStandaloneWindow", () => {
  it("treats a window with an opener as a popup", () => {
    expect(isStandaloneWindow(input({ opener: {} }))).toBe(true)
    // Even with browser chrome and history, an opener means script-opened.
    expect(isStandaloneWindow(input({ opener: {}, outerHeight: 1000, innerHeight: 700, historyLength: 5 }))).toBe(true)
  })

  it("treats a chrome-less fresh desktop window as a popup", () => {
    expect(isStandaloneWindow(input({ outerHeight: 800, innerHeight: 800 }))).toBe(true)
    expect(isStandaloneWindow(input({ outerHeight: 816, innerHeight: 800 }))).toBe(true)
  })

  it("keeps a normal tab open", () => {
    // A tab has a tab strip and toolbar, ~90px of chrome.
    expect(isStandaloneWindow(input({ outerHeight: 890, innerHeight: 800 }))).toBe(false)
  })

  it("keeps a navigated app window open", () => {
    expect(isStandaloneWindow(input({ outerHeight: 800, innerHeight: 800, historyLength: 3 }))).toBe(false)
  })

  it("never auto-closes on touch devices, where tabs are chrome-less too", () => {
    expect(isStandaloneWindow(input({ desktop: false, outerHeight: 800, innerHeight: 800 }))).toBe(false)
  })
})
