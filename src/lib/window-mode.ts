/**
 * Detects whether a page runs in the small standalone window an app (such as
 * ChatGPT) opens for a deep link, rather than a normal browser tab. Only a
 * window we can close is worth auto-closing after the JIT approval.
 */

export interface WindowModeInput {
  /** Reference to the window that opened this one, if any. */
  opener: unknown
  outerHeight: number
  innerHeight: number
  historyLength: number
  /** False on touch devices, where a tab also reports outerHeight === innerHeight. */
  desktop: boolean
}

/** Current browser window as detector input. */
export function currentWindowMode(): WindowModeInput {
  const hasMatchMedia = typeof window.matchMedia === "function"
  return {
    opener: window.opener,
    outerHeight: window.outerHeight,
    innerHeight: window.innerHeight,
    historyLength: window.history.length,
    // No matchMedia (older browsers, jsdom) is treated as desktop.
    desktop: hasMatchMedia ? window.matchMedia("(pointer: fine)").matches : true,
  }
}

/**
 * True when this page is in a popup/app window instead of a tab.
 *
 * A window opened by another window keeps an `opener` reference, which is the
 * reliable signal. When an app severs it, fall back to the window shape: a
 * browser tab has a tab strip and toolbar between `outerHeight` and
 * `innerHeight`, while a chrome-less popup does not. A fresh page (no
 * navigation history) in a chrome-less desktop window is treated as a popup.
 */
export function isStandaloneWindow(win: WindowModeInput = currentWindowMode()): boolean {
  if (win.opener) return true
  if (!win.desktop) return false
  const chromeHeight = win.outerHeight - win.innerHeight
  return win.historyLength <= 1 && chromeHeight >= 0 && chromeHeight <= 40
}
