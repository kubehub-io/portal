/**
 * Post-login return URL.
 *
 * Deep links such as `/dashboard/jitApprove?clusterName=…&requestId=…` must
 * survive the Keycloak round trip: the unauthenticated shell stashes the
 * current path+query in `sessionStorage`, and the auth callback redirects
 * back to it after the token exchange instead of always landing on
 * `/dashboard`. `sessionStorage` survives the redirect in the same tab and is
 * discarded when the tab closes, which suits short-lived approval links.
 */

export const RETURN_URL_STORAGE_KEY = "kubehub:returnUrl"

const CALLBACK_PATH = "/auth/callback"

/**
 * Returns `url` only when it is a safe same-origin relative path. Absolute
 * URLs, protocol-relative URLs (`//host`), the landing page and the auth
 * callback itself are rejected so a stashed value can never become an open
 * redirect or a login loop.
 */
export function sanitizeReturnUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  if (!trimmed.startsWith("/")) return null
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null
  if (trimmed.includes("\\")) return null
  const path = trimmed.split(/[?#]/)[0]
  if (!path || path === "/" || path === CALLBACK_PATH || path.startsWith(`${CALLBACK_PATH}/`)) {
    return null
  }
  return trimmed
}

function currentLocation(): string | null {
  if (typeof window === "undefined") return null
  return `${window.location.pathname}${window.location.search}`
}

/** Stash `url` (default: the current location) for after the auth redirect. */
export function stashReturnUrl(url?: string): void {
  try {
    const target = sanitizeReturnUrl(url ?? currentLocation())
    if (target) {
      sessionStorage.setItem(RETURN_URL_STORAGE_KEY, target)
    }
  } catch {
    // sessionStorage unavailable (private mode, SSR) — login falls back to /dashboard.
  }
}

/** Read and clear the stashed return URL, if any. */
export function consumeReturnUrl(): string | null {
  try {
    const raw = sessionStorage.getItem(RETURN_URL_STORAGE_KEY)
    sessionStorage.removeItem(RETURN_URL_STORAGE_KEY)
    return sanitizeReturnUrl(raw)
  } catch {
    return null
  }
}
