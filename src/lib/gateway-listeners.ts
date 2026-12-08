import type { APIDiscoveryResult, ResourceDescriptor } from "@/lib/api/k8s-client"

/**
 * Listener computation for the HTTPRoute create flow.
 *
 * HTTPRoute (unlike HubHttpRoute) needs a `parentRef` and a `hostname`. Both
 * are derived from the listener the user picks: listeners come from Gateways
 * directly and from ListenerSets attached to a Gateway in `kube-system`.
 */

export const GATEWAY_API_GROUP = "gateway.networking.k8s.io"

export type ListenerExposure = "internal" | "public" | "unknown"

export interface GatewayListenerOption {
  /** Stable id used as the Select value, e.g. `listenerset:kubehub-local:wildcard-https`. */
  id: string
  sourceKind: "Gateway" | "ListenerSet"
  sourceName: string
  sourceNamespace?: string
  listenerName: string
  hostname: string
  port: number
  protocol: string
  exposure: ListenerExposure
  isWildcard: boolean
  wildcardDomain?: string
}

export interface GatewayParentRef {
  group: string
  kind: string
  name: string
  namespace?: string
  sectionName: string
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

/**
 * Resolve the descriptor for a Gateway API kind from API discovery, preferring
 * the group's preferred version. ListenerSet in particular has moved between
 * versions, so hardcoding its group/version is unreliable.
 */
export function descriptorForKind(
  discovery: APIDiscoveryResult | undefined,
  kind: string,
  fallback: ResourceDescriptor,
): ResourceDescriptor {
  if (!discovery) return fallback
  const group = discovery.groups.find((g) => g.name === fallback.group)
  if (!group?.resources) return fallback

  const candidates = group.resources.filter(
    (resource) => resource.kind === kind || resource.name === fallback.resource,
  )
  if (candidates.length === 0) return fallback

  const preferred = group.preferredVersion?.version
  const resource =
    candidates.find((candidate) => candidate.version === preferred) ?? candidates[0]

  return {
    group: group.name,
    version: resource.version ?? preferred ?? fallback.version,
    resource: resource.name,
  }
}

function isListenerReady(statusListeners: unknown[], name: string): boolean {
  for (const entry of statusListeners) {
    const record = asRecord(entry)
    if (!record || record.name !== name) continue

    // Only offer listeners that can actually serve an HTTPRoute.
    if (Array.isArray(record.supportedKinds) && record.supportedKinds.length > 0) {
      const supportsHttpRoute = record.supportedKinds.some((supported) => {
        const kind = asRecord(supported)?.kind
        return typeof kind === "string" && kind.toLowerCase() === "httproute"
      })
      if (!supportsHttpRoute) return false
    }

    const conditions = Array.isArray(record.conditions) ? record.conditions : []
    const accepted = conditions.some(
      (condition) => asRecord(condition)?.type === "Accepted" && asRecord(condition)?.status === "True",
    )
    const programmed = conditions.some(
      (condition) => asRecord(condition)?.type === "Programmed" && asRecord(condition)?.status === "True",
    )
    return accepted && programmed
  }
  return false
}

function isPlaceholderListener(name: string, hostname: string): boolean {
  return (
    name === "kubehub.placeholder" ||
    name === "kubehub-placeholder" ||
    hostname === "kubehub.placeholder"
  )
}

function listenerExposure(source: Record<string, unknown>): ListenerExposure {
  const metadata = asRecord(source.metadata)
  const labels = asRecord(metadata?.labels) ?? {}
  const profile = asString(labels["gateway.kubehub.io/profile"])

  // HubGatewayProfile-owned ListenerSets carry the profile both as a label
  // and as the owner reference name (`local` / `public`).
  const ownerNames = Array.isArray(metadata?.ownerReferences)
    ? metadata.ownerReferences
        .map((owner) => asString(asRecord(owner)?.kind) === "HubGatewayProfile" ? asString(asRecord(owner)?.name) : undefined)
        .filter(Boolean)
    : []
  const effectiveProfile = profile ?? ownerNames[0]

  if (effectiveProfile === "local") return "internal"
  if (effectiveProfile === "public") return "public"
  return "unknown"
}

function collectListeners(
  source: Record<string, unknown>,
  sourceKind: "Gateway" | "ListenerSet",
  exposure: ListenerExposure,
): GatewayListenerOption[] {
  const metadata = asRecord(source.metadata)
  const spec = asRecord(source.spec)
  const status = asRecord(source.status)
  const listeners = Array.isArray(spec?.listeners) ? spec.listeners : []
  const statusListeners = Array.isArray(status?.listeners) ? status.listeners : []

  const options: GatewayListenerOption[] = []
  for (const listener of listeners) {
    const record = asRecord(listener)
    if (!record) continue
    const name = asString(record.name)
    if (!name) continue

    const hostname = asString(record.hostname) ?? ""
    if (isPlaceholderListener(name, hostname)) continue
    if (!isListenerReady(statusListeners, name)) continue

    const sourceName = asString(metadata?.name) ?? ""
    const isWildcard = hostname.startsWith("*.")

    options.push({
      id: `${sourceKind.toLowerCase()}:${sourceName}:${name}`,
      sourceKind,
      sourceName,
      sourceNamespace: asString(metadata?.namespace),
      listenerName: name,
      hostname,
      port: Number(record.port) || 0,
      protocol: asString(record.protocol) ?? (sourceKind === "ListenerSet" ? "HTTPS" : "HTTP"),
      exposure,
      isWildcard,
      wildcardDomain: isWildcard ? hostname.replace(/^\*\./, "") : undefined,
    })
  }
  return options
}

/**
 * Compute every usable listener from Gateways and ListenerSets (both are
 * listed from `kube-system` by the caller), filtering out the
 * `kubehub.placeholder` listener and any listener that is not ready.
 * Sorted so `internal` exposure comes first, then `public`, then unknown.
 */
export function computeGatewayListeners(
  gateways: Record<string, unknown>[],
  listenerSets: Record<string, unknown>[],
): GatewayListenerOption[] {
  const options: GatewayListenerOption[] = []

  for (const gateway of gateways) {
    options.push(...collectListeners(gateway, "Gateway", "unknown"))
  }
  for (const listenerSet of listenerSets) {
    options.push(...collectListeners(listenerSet, "ListenerSet", listenerExposure(listenerSet)))
  }

  const exposureRank = (exposure: ListenerExposure) =>
    exposure === "internal" ? 0 : exposure === "public" ? 1 : 2

  options.sort((a, b) => {
    const byExposure = exposureRank(a.exposure) - exposureRank(b.exposure)
    if (byExposure !== 0) return byExposure
    const bySource = a.sourceName.localeCompare(b.sourceName)
    if (bySource !== 0) return bySource
    return a.listenerName.localeCompare(b.listenerName)
  })

  return options
}

/** The HTTPRoute `parentRef` for a picked listener, including `sectionName`. */
export function buildParentRef(listener: GatewayListenerOption): GatewayParentRef {
  return {
    group: GATEWAY_API_GROUP,
    kind: listener.sourceKind,
    name: listener.sourceName,
    ...(listener.sourceNamespace ? { namespace: listener.sourceNamespace } : {}),
    sectionName: listener.listenerName,
  }
}

/**
 * The hostname to pre-populate for a picked listener: the hardcoded hostname
 * when the listener has one, `<name>.<domain>` for wildcard listeners, and
 * empty when the listener has no hostname (the user types one).
 */
export function autoHostname(listener: GatewayListenerOption, name: string): string {
  if (!listener.hostname) return ""
  if (!listener.isWildcard) return listener.hostname
  if (!name || !listener.wildcardDomain) return ""
  return `${name}.${listener.wildcardDomain}`
}

/** True when an existing HTTPRoute already claims `hostname`. */
export function hostnameConflictExists(
  routes: Record<string, unknown>[],
  hostname: string,
): boolean {
  if (!hostname) return false
  return routes.some((route) => {
    const spec = asRecord(route.spec)
    const hostnames = Array.isArray(spec?.hostnames) ? spec.hostnames : []
    return hostnames.includes(hostname)
  })
}
