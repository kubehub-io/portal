/**
 * Decoding of base64 payloads carried by review-before-executing deeplinks:
 *
 * - `/dashboard/shellcommand?command={base64}`
 * - `/dashboard/yamlapply?content={base64}`
 *
 * Base64 here is an encoding for transport in a URL, not encryption: anyone
 * can decode it, and the portal never executes it without the signed-in user
 * reviewing the decoded text and explicitly approving. Both standard and
 * URL-safe alphabets are accepted, padding is optional, and a `+` that was
 * mangled into a space by query-string decoding is restored.
 */

function normalizeBase64(input: string): string | null {
  // A literal "+" in a query value decodes to a space; base64 never contains
  // spaces, so restore those before stripping other whitespace.
  const restored = input.replace(/ /g, "+").replace(/\s/g, "")
  const standard = restored.replace(/-/g, "+").replace(/_/g, "/")
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(standard)) return null
  const unpadded = standard.replace(/=+$/, "")
  if (unpadded.length % 4 === 1) return null
  return unpadded.padEnd(Math.ceil(unpadded.length / 4) * 4, "=")
}

/**
 * Decode a base64 (or base64url) query parameter to a UTF-8 string.
 * Returns null for missing, malformed, or non-UTF-8 content.
 */
export function decodeBase64Content(
  input: string | null | undefined,
): string | null {
  if (!input) return null
  const normalized = normalizeBase64(input)
  if (normalized === null || normalized === "") return null
  try {
    const binary = atob(normalized)
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * Render command text for human review: control characters other than tab
 * and newline (e.g. ESC sequences that could disguise what will run in a
 * terminal) are shown as visible `\xNN` escapes instead of acting invisibly.
 */
export function toVisibleCommandText(text: string): string {
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, (ch) => {
    const code = ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")
    return `\\x${code}`
  })
}

/**
 * Text to type into the interactive shell: the command exactly as reviewed,
 * with a carriage return appended when it does not already end in a newline,
 * so the shell accepts the line.
 */
export function toShellInput(command: string): string {
  return /[\r\n]$/.test(command) ? command : `${command}\r`
}
