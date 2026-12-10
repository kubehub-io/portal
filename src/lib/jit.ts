/**
 * Decoding of the signed JIT request token carried in
 * `/dashboard/jitApprove?requestToken={token}`.
 *
 * The token is a JWT issued by the sign API (`iss=kubehubjit`, `jit=true`,
 * expires 10 minutes after issue). Decoding here is for display only — the
 * claims shown to the approver are unverified hints; the approve API
 * re-verifies the signature server-side before creating any RBAC binding.
 * Claim spellings vary between the sign request/response shapes, so the
 * common snake_case and camelCase aliases are all accepted.
 */

export interface JitRequestClaims {
  /** Requesting client application (`azp` claim, aliased as `source`). */
  azp?: string
  source?: string
  serviceAccount?: string
  role?: string
  clusterRole?: string
  clusterName?: string
  clusterId?: string
  namespace?: string
  requestId?: string
  tenantId?: string
  issuer?: string
  subject?: string
  jit?: boolean
  /** Seconds since epoch. */
  expiresAt?: number
  /** Seconds since epoch. */
  issuedAt?: number
  raw: Record<string, unknown>
}

export const JIT_VALID_FOR_OPTIONS = ["5m", "10m", "15m"] as const
export type JitValidFor = (typeof JIT_VALID_FOR_OPTIONS)[number]

export const JIT_MAX_RENEW_MIN = 0
export const JIT_MAX_RENEW_MAX = 10

function asString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim() !== "") return value
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".")
  if (parts.length !== 3) return null
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/")
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
    const json = new TextDecoder().decode(bytes)
    const parsed: unknown = JSON.parse(json)
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Parse (without verifying) a JIT request token. Returns null when malformed. */
export function parseJitRequestToken(token: string | null | undefined): JitRequestClaims | null {
  if (!token) return null
  const raw = decodeJwtPayload(token.trim())
  if (!raw) return null

  const azp = asString(raw.azp)
  const source = azp ?? asString(raw.source)
  return {
    azp: source,
    source,
    serviceAccount: asString(raw.service_account) ?? asString(raw.serviceAccount),
    role: asString(raw.role),
    clusterRole: asString(raw.cluster_role) ?? asString(raw.clusterRole),
    clusterName: asString(raw.cluster_name) ?? asString(raw.clusterName) ?? asString(raw.cluster),
    clusterId: asString(raw.cluster_id) ?? asString(raw.clusterId),
    namespace: asString(raw.namespace),
    requestId: asString(raw.request_id) ?? asString(raw.requestId),
    tenantId: asString(raw.tenant_id) ?? asString(raw.tenantId),
    issuer: asString(raw.iss),
    subject: asString(raw.sub),
    jit: raw.jit === true,
    expiresAt: asNumber(raw.exp),
    issuedAt: asNumber(raw.iat),
    raw,
  }
}

export interface JitRoleRef {
  kind: "Role" | "ClusterRole"
  name: string
}

/** The single role/clusterRole granted by a request (role wins if both are set). */
export function getJitRoleRef(claims: JitRequestClaims): JitRoleRef | null {
  if (claims.role) return { kind: "Role", name: claims.role }
  if (claims.clusterRole) return { kind: "ClusterRole", name: claims.clusterRole }
  return null
}

/** Cluster identifier to display and to address in the approve endpoint path. */
export function getJitClusterName(claims: JitRequestClaims): string | undefined {
  return claims.clusterName ?? claims.clusterId
}

export function isJitTokenExpired(claims: JitRequestClaims, nowMs: number = Date.now()): boolean {
  return claims.expiresAt !== undefined && claims.expiresAt * 1000 <= nowMs
}

/** Validate the approver-supplied `maxRenew` (integer, 0–10). Returns an error message or null. */
export function validateJitMaxRenew(value: string): string | null {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return "Enter a whole number between 0 and 10"
  const parsed = Number.parseInt(trimmed, 10)
  if (parsed < JIT_MAX_RENEW_MIN || parsed > JIT_MAX_RENEW_MAX) {
    return "Max renew must be between 0 and 10"
  }
  return null
}
