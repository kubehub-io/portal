import type { APIDiscoveryResult } from "@/lib/api/k8s-client"
import {
  groupIconIdForApiGroup,
  type GroupIconId,
} from "@/lib/group-icon"
import { buildResourceTypes, resourceTypeKey } from "@/lib/resource-types"

/**
 * A built-in tab that can be favorited or hidden.
 * `id` is the stable identity used by user preferences — never derive it from the label.
 *
 * Resource types discovered from the cluster (native resources and CRDs) are not
 * part of this registry. They are pinned by identity and rendered through the
 * generic viewer; see `resourceTypeHref`.
 */
export interface NavItem {
  id: string
  label: string
  href: string
  description?: string
  /** Stays reachable even when the cluster is stopped. */
  availableWhenStopped?: boolean
  /**
   * API plural this page lists. Used to resolve a discovered resource type to the
   * curated page instead of the generic viewer. Control-plane pages (Clusters) have
   * no Kubernetes plural and are never resolved from discovery.
   */
  k8sPlural?: string
  /** Exact discovered resource identity for curated pages. */
  k8sGroup?: string
  k8sVersion?: string
  k8sKind?: string
  /** Icon for standalone rows (and their favorites), when they are not in a group. */
  groupIcon?: GroupIconId
}

export interface NavGroup {
  id: string
  label: string
  items: NavItem[]
}

export const CUSTOM_RESOURCES_PATH = "/dashboard/custom-resources"
export const CUSTOM_RESOURCES_TYPE_PARAM = "type"

/** Fixed utility entry, rendered at the bottom of the sidebar. */
export const CUSTOM_RESOURCES_NAV_ITEM: NavItem = {
  id: "custom-resources",
  label: "Custom Resources",
  href: CUSTOM_RESOURCES_PATH,
  description: "Browse any resource type through the generic viewer",
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "control-plane",
    label: "Control Plane",
    items: [
      {
        id: "clusters",
        label: "Clusters",
        href: "/dashboard/clusters",
        description: "Cluster lifecycle and control-plane settings",
        availableWhenStopped: true,
      },
      {
        id: "nodes",
        label: "Nodes",
        href: "/dashboard/nodes",
        description: "Control-plane nodes merged with Kubernetes nodes",
        availableWhenStopped: true,
        k8sPlural: "nodes",
      },
    ],
  },
  {
    id: "workloads",
    label: "Workloads",
    items: [
      { id: "pods", label: "Pods", href: "/dashboard/workloads/pods", k8sPlural: "pods" },
      { id: "deployments", label: "Deployments", href: "/dashboard/workloads/deployments", k8sPlural: "deployments" },
      { id: "statefulsets", label: "StatefulSets", href: "/dashboard/workloads/statefulsets", k8sPlural: "statefulsets" },
      { id: "daemonsets", label: "DaemonSets", href: "/dashboard/workloads/daemonsets", k8sPlural: "daemonsets" },
      { id: "replicasets", label: "ReplicaSets", href: "/dashboard/workloads/replicasets", k8sPlural: "replicasets" },
      { id: "jobs", label: "Jobs", href: "/dashboard/workloads/jobs", k8sPlural: "jobs" },
      { id: "cronjobs", label: "CronJobs", href: "/dashboard/workloads/cronjobs", k8sPlural: "cronjobs" },
    ],
  },
  {
    id: "storage",
    label: "Storage",
    items: [
      { id: "persistentvolumeclaims", label: "PersistentVolumeClaims", href: "/dashboard/pvc", k8sPlural: "persistentvolumeclaims" },
      { id: "persistentvolumes", label: "PersistentVolumes", href: "/dashboard/pv", k8sPlural: "persistentvolumes" },
    ],
  },
  {
    id: "network",
    label: "Network",
    items: [
      { id: "services", label: "Services", href: "/dashboard/services", k8sPlural: "services" },
      { id: "endpointslices", label: "EndpointSlices", href: "/dashboard/endpointslices", k8sPlural: "endpointslices" },
      {
        id: "hubhttproutes",
        label: "HubHttpRoutes",
        href: "/dashboard/hubhttproutes",
        k8sPlural: "hubhttproutes",
        k8sGroup: "gateway.kubehub.io",
        k8sVersion: "v1alpha1",
        k8sKind: "HubHttpRoute",
      },
    ],
  },
  // Groups below are filled from API discovery at render time; see
  // RESOURCE_GROUP_RULES. They carry no built-in tabs of their own.
  { id: "gateway", label: "Gateway", items: [] },
  { id: "security", label: "Security", items: [] },
  {
    id: "config",
    label: "Configuration",
    items: [
      { id: "configmaps", label: "ConfigMaps", href: "/dashboard/configmaps", k8sPlural: "configmaps" },
      { id: "secrets", label: "Secrets", href: "/dashboard/secrets", k8sPlural: "secrets" },
    ],
  },
  { id: "fluxcd", label: "FluxCD", items: [] },
  { id: "sandbox", label: "Sandbox", items: [] },
  { id: "postgres", label: "Postgres", items: [] },
  { id: "valkey", label: "Valkey", items: [] },
  { id: "cert-manager", label: "cert-manager", items: [] },
]

/**
 * Which discovered resource types belong in which sidebar group. Curated
 * pages stay in NAV_GROUPS; these rules only add types the generic viewer
 * serves, so the sidebar can list them without a dedicated page per kind.
 */
export interface ResourceGroupRule {
  /** Sidebar group that receives matching resource types. */
  groupId: string
  /** Exact API group names; "" is the core group. */
  apiGroups?: string[]
  /** API groups matched by suffix, e.g. ".fluxcd.io". */
  apiGroupSuffixes?: string[]
  /** Restrict to these kinds; absent means every kind in the matching groups. */
  kinds?: string[]
  /** Preferred display order; unlisted kinds follow alphabetically. */
  kindOrder?: string[]
  /** Only include when this managed controller is enabled on the cluster. */
  requiresController?: string
  /** Curated page per kind, used instead of the generic viewer. */
  curated?: Record<string, { id: string; href: string }>
}

export const RESOURCE_GROUP_RULES: ResourceGroupRule[] = [
  // Storage
  { groupId: "storage", apiGroups: ["storage.k8s.io"], kinds: ["StorageClass"] },
  // Network
  { groupId: "network", apiGroups: [""], kinds: ["Endpoints"] },
  { groupId: "network", apiGroups: ["gateway.kubehub.io"], kinds: ["HubGatewayProfile"] },
  // Gateway
  {
    groupId: "gateway",
    apiGroups: ["gateway.networking.k8s.io"],
    kindOrder: ["Gateway", "HTTPRoute", "HttpRoute", "ListenerSet", "GRPCRoute", "TCPRoute", "UDPRoute"],
    curated: { HTTPRoute: { id: "gateway-httproute", href: "/dashboard/httproutes" } },
  },
  // Security
  {
    groupId: "security",
    apiGroups: ["", "rbac.authorization.k8s.io"],
    kinds: ["ServiceAccount", "Role", "ClusterRole", "RoleBinding", "ClusterRoleBinding"],
    kindOrder: ["ServiceAccount", "Role", "ClusterRole", "RoleBinding", "ClusterRoleBinding"],
  },
  // Configuration
  {
    groupId: "config",
    apiGroups: ["node.k8s.io", "coordination.k8s.io"],
    kinds: ["RuntimeClass", "Lease"],
    kindOrder: ["RuntimeClass", "Lease"],
  },
  // FluxCD is always on: shown whenever its CRDs are served.
  { groupId: "fluxcd", apiGroupSuffixes: [".fluxcd.io"] },
  // Sandbox and Postgres follow their managed operator toggles.
  {
    groupId: "sandbox",
    apiGroups: ["agents.x-k8s.io", "extensions.agents.x-k8s.io"],
    requiresController: "agent-sandbox",
  },
  {
    groupId: "postgres",
    apiGroups: ["cnpg.io"],
    apiGroupSuffixes: [".cnpg.io"],
    requiresController: "cnpg",
  },
  // Valkey and cert-manager follow their managed operator toggles.
  {
    groupId: "valkey",
    apiGroups: ["valkey.io"],
    apiGroupSuffixes: [".valkey.io"],
    requiresController: "valkey",
  },
  {
    groupId: "cert-manager",
    apiGroups: ["cert-manager.io"],
    apiGroupSuffixes: [".cert-manager.io"],
    requiresController: "cert-manager",
  },
]

export interface GroupResourceItem {
  groupId: string
  item: NavItem
}

function matchesRule(
  entry: { group: string; kind: string },
  rule: ResourceGroupRule,
): boolean {
  const groupMatches =
    rule.apiGroups?.includes(entry.group) === true ||
    rule.apiGroupSuffixes?.some((suffix) => entry.group.endsWith(suffix)) === true
  if (!groupMatches) return false
  return !rule.kinds || rule.kinds.includes(entry.kind)
}

/**
 * Resource types to show inside sidebar groups, resolved from discovery.
 * Curated pages win when a rule names one; everything else links to the
 * generic viewer. Sandbox, Postgres, Valkey and cert-manager entries appear
 * only when their managed controller is enabled.
 */
export function getGroupResourceItems(
  discovery?: APIDiscoveryResult,
  enabledControllers: string[] = [],
): GroupResourceItem[] {
  if (!discovery) return []
  const entries = buildResourceTypes(discovery)
  const result: GroupResourceItem[] = []
  const seen = new Set<string>()

  for (const rule of RESOURCE_GROUP_RULES) {
    if (rule.requiresController && !enabledControllers.includes(rule.requiresController)) continue

    const order = rule.kindOrder ?? []
    const rank = (kind: string) => {
      const index = order.indexOf(kind)
      return index === -1 ? order.length : index
    }
    const matching = entries
      .filter((entry) => matchesRule(entry, rule))
      .sort((a, b) => rank(a.kind) - rank(b.kind) || a.kind.localeCompare(b.kind))

    for (const entry of matching) {
      const curated = rule.curated?.[entry.kind]
      const id = curated?.id ?? resourceTypeNavId(entry.key)
      if (seen.has(`${rule.groupId}:${id}`)) continue
      seen.add(`${rule.groupId}:${id}`)
      result.push({
        groupId: rule.groupId,
        item: {
          id,
          label: entry.kind,
          href: curated?.href ?? resourceTypeHref(entry),
          k8sPlural: entry.plural,
          k8sGroup: entry.group,
          k8sVersion: entry.version,
          k8sKind: entry.kind,
        },
      })
    }
  }

  return result
}

/**
 * Tabs shown at the top level of the sidebar, next to the group headers
 * rather than inside a group.
 */
export const STANDALONE_NAV_ITEMS: NavItem[] = [
  {
    id: "namespaces",
    label: "Namespaces",
    href: "/dashboard/namespaces",
    k8sPlural: "namespaces",
    groupIcon: "namespaces",
  },
  {
    id: "events",
    label: "Events",
    href: "/dashboard/events",
    k8sPlural: "events",
    groupIcon: "events",
  },
]

export const NAV_ITEMS: NavItem[] = [
  ...NAV_GROUPS.flatMap((group) => group.items),
  ...STANDALONE_NAV_ITEMS,
  CUSTOM_RESOURCES_NAV_ITEM,
]

export function getNavItem(id: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => item.id === id)
}

/** Curated page that already lists `plural`, if the portal has one. */
export function getNavItemForPlural(plural: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => item.k8sPlural === plural)
}

/** Sidebar group a built-in tab belongs to, if it is in a group. */
export function getNavGroupIdForItemId(itemId: string): string | undefined {
  return NAV_GROUPS.find((group) => group.items.some((item) => item.id === itemId))?.id
}

/**
 * Icon for a favorite entry: its group's icon. System groups (Flux,
 * CloudNativePG, Agent Sandbox, cert-manager, Valkey) win by API group, then the
 * built-in tab's sidebar group, then the generic group icon.
 */
export function groupIconIdForFavorite(favorite: {
  id: string
  group?: string
  version?: string
  kind?: string
}): GroupIconId {
  const apiGroupIcon = groupIconIdForApiGroup(favorite.group)
  if (apiGroupIcon) return apiGroupIcon

  const navItem = getNavItem(favorite.id)
  const navGroupId = navItem ? getNavGroupIdForItemId(navItem.id) : undefined
  if (navGroupId) return navGroupId as GroupIconId
  if (navItem?.groupIcon) return navItem.groupIcon

  if (favorite.group && favorite.version && favorite.kind) {
    const curated = getNavItemForResourceType({
      group: favorite.group === "core" ? "" : favorite.group,
      version: favorite.version,
      kind: favorite.kind,
    })
    const curatedGroupId = curated ? getNavGroupIdForItemId(curated.id) : undefined
    if (curatedGroupId) return curatedGroupId as GroupIconId
  }

  return "other"
}

export function getNavItemForResourceType(resource: {
  group: string
  version: string
  kind: string
}): NavItem | undefined {
  return NAV_ITEMS.find(
    (item) => item.k8sGroup === resource.group && item.k8sVersion === resource.version && item.k8sKind === resource.kind,
  )
}

export function isNavItemActive(pathname: string, item: NavItem): boolean {
  return pathname === item.href || pathname.startsWith(item.href + "/")
}

/**
 * Identifies a resource type served by the cluster. Custom resource definitions
 * have no curated page, so they are favorited by identity and rendered through
 * the generic viewer.
 */
export function resourceTypeNavId(key: string): string {
  return `crd:${key}`
}

export function resourceTypeHref(entry: { group: string; version: string; kind: string }): string {
  const params = new URLSearchParams()
  params.set(CUSTOM_RESOURCES_TYPE_PARAM, resourceTypeKey(entry.group, entry.version, entry.kind))
  return `${CUSTOM_RESOURCES_PATH}?${params.toString()}`
}

/**
 * Nav ids (`crd:<group>/<version>/<kind>`) for every resource type the active
 * cluster serves, or null while discovery hasn't loaded (initial load, a
 * cluster that is still being created, or a failed discovery) — callers must
 * not treat "unknown" as "missing".
 */
export function availableResourceTypeNavIds(
  discovery?: APIDiscoveryResult,
): Set<string> | null {
  if (!discovery) return null
  return new Set(buildResourceTypes(discovery).map((entry) => resourceTypeNavId(entry.key)))
}

export interface ResourceTypeFavoriteAvailability {
  unreachable: boolean
  reason?: string
}

/**
 * Whether a pinned resource-type favorite can be served by the active
 * cluster. Favorites are matched by their `crd:` id, which is stable across
 * clusters and encodes the exact group/version/kind the generic viewer
 * needs. Built-in favorites are unaffected (handled by nav availability),
 * and an unloaded discovery never disables a favorite.
 */
export function resourceTypeFavoriteAvailability(
  favorite: { id: string },
  availableIds: Set<string> | null,
  clusterStopped: boolean,
): ResourceTypeFavoriteAvailability {
  if (!favorite.id.startsWith("crd:")) return { unreachable: false }
  if (clusterStopped) return { unreachable: true, reason: "Cluster is stopped" }
  if (!availableIds) return { unreachable: false }
  if (availableIds.has(favorite.id)) return { unreachable: false }
  return { unreachable: true, reason: "Not available on this cluster" }
}

