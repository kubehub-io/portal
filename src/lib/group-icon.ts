/**
 * Group icons: one icon per sidebar group, shown on the group header.
 * Favorite entries reuse their group's icon so a pinned tab keeps its
 * group identity outside the group. Resource types from systems Portal
 * itself depends on (Flux, CloudNativePG, Agent Sandbox, cert-manager)
 * get that system's mark by API group; everything else is generic.
 */

export type SystemIconId = "fluxcd" | "cnpg" | "agent-sandbox" | "cert-manager"

/** Sidebar group ids that carry an icon, plus system and generic groups. */
export type GroupIconId =
  | "control-plane"
  | "basic"
  | "workloads"
  | "network"
  | "storage"
  | "config"
  | "favorites"
  | SystemIconId
  | "other"

/**
 * System mark for an API group, or undefined for plain Kubernetes and
 * unknown groups. `group` may be an API group (`source.toolkit.fluxcd.io`),
 * the `core` label, or undefined.
 */
export function systemIconIdForApiGroup(
  group: string | undefined,
): SystemIconId | undefined {
  if (!group || group === "core") return undefined
  if (group === "agents.x-k8s.io" || group.endsWith(".agents.x-k8s.io")) return "agent-sandbox"
  if (group === "fluxcd.io" || group.endsWith(".fluxcd.io")) return "fluxcd"
  if (group === "cnpg.io" || group.endsWith(".cnpg.io")) return "cnpg"
  if (group === "cert-manager.io" || group.endsWith(".cert-manager.io")) {
    return "cert-manager"
  }
  return undefined
}
