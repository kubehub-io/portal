import type { APIDiscoveryResult } from "@/lib/api/k8s-client"
import {
  systemIconIdForApiGroup,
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
    id: "basic",
    label: "Basic",
    items: [
      { id: "namespaces", label: "Namespaces", href: "/dashboard/namespaces", k8sPlural: "namespaces" },
      { id: "events", label: "Events", href: "/dashboard/events", k8sPlural: "events" },
    ],
  },
  {
    id: "workloads",
    label: "Workloads",
    items: [
      { id: "pods", label: "Pods", href: "/dashboard/workloads/pods", k8sPlural: "pods" },
      { id: "deployments", label: "Deployments", href: "/dashboard/workloads/deployments", k8sPlural: "deployments" },
      { id: "daemonsets", label: "DaemonSets", href: "/dashboard/workloads/daemonsets", k8sPlural: "daemonsets" },
      { id: "statefulsets", label: "StatefulSets", href: "/dashboard/workloads/statefulsets", k8sPlural: "statefulsets" },
      { id: "replicasets", label: "ReplicaSets", href: "/dashboard/workloads/replicasets", k8sPlural: "replicasets" },
      { id: "jobs", label: "Jobs", href: "/dashboard/workloads/jobs", k8sPlural: "jobs" },
      { id: "cronjobs", label: "CronJobs", href: "/dashboard/workloads/cronjobs", k8sPlural: "cronjobs" },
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
  {
    id: "storage",
    label: "Storage",
    items: [
      { id: "persistentvolumes", label: "PersistentVolumes", href: "/dashboard/pv", k8sPlural: "persistentvolumes" },
      { id: "persistentvolumeclaims", label: "PersistentVolumeClaims", href: "/dashboard/pvc", k8sPlural: "persistentvolumeclaims" },
    ],
  },
  {
    id: "config",
    label: "Config",
    items: [
      { id: "configmaps", label: "ConfigMaps", href: "/dashboard/configmaps", k8sPlural: "configmaps" },
      { id: "secrets", label: "Secrets", href: "/dashboard/secrets", k8sPlural: "secrets" },
    ],
  },
]

export const NAV_ITEMS: NavItem[] = [
  ...NAV_GROUPS.flatMap((group) => group.items),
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
 * CloudNativePG, Agent Sandbox, cert-manager) win by API group, then the
 * built-in tab's sidebar group, then the generic group icon.
 */
export function groupIconIdForFavorite(favorite: {
  id: string
  group?: string
  version?: string
  kind?: string
}): GroupIconId {
  const systemIcon = systemIconIdForApiGroup(favorite.group)
  if (systemIcon) return systemIcon

  const navItem = getNavItem(favorite.id)
  const navGroupId = navItem ? getNavGroupIdForItemId(navItem.id) : undefined
  if (navGroupId) return navGroupId as GroupIconId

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

/** Gateway API resource pages surfaced directly in the Network group when installed. */
export function getGatewayNavItems(discovery?: APIDiscoveryResult): NavItem[] {
  if (!discovery) return []

  const resourceTypes = buildResourceTypes(discovery)
  const gatewayGroup = "gateway.networking.k8s.io"
  if (!resourceTypes.some((entry) => entry.group === gatewayGroup && entry.kind === "Gateway")) {
    return []
  }

  const targets: {
    id: string
    label: string
    group: string
    kinds: string[]
    /** Curated page href. HTTPRoute has one (with a create flow); the rest use the generic viewer. */
    href?: string
  }[] = [
    { id: "gateway-httproute", label: "HttpRoute", group: gatewayGroup, kinds: ["HTTPRoute", "HttpRoute"], href: "/dashboard/httproutes" },
    { id: "gateway-gateway", label: "Gateway", group: gatewayGroup, kinds: ["Gateway"] },
    {
      id: "gateway-hub-profile",
      label: "HubGatewayProfile",
      group: "gateway.kubehub.io",
      kinds: ["HubGatewayProfile"],
    },
  ]

  return targets.flatMap((target) => {
    const group = discovery.groups.find((item) => item.name === target.group)
    const preferredVersion = group?.preferredVersion.version
    const resource = resourceTypes.find(
      (entry) =>
        entry.group === target.group &&
        target.kinds.includes(entry.kind) &&
        entry.version === preferredVersion,
    ) ?? resourceTypes.find(
      (entry) => entry.group === target.group && target.kinds.includes(entry.kind),
    )
    if (!resource) return []

    return [{
      id: target.id,
      label: target.label,
      href: target.href ?? resourceTypeHref(resource),
      k8sPlural: resource.plural,
      k8sGroup: resource.group,
      k8sVersion: resource.version,
      k8sKind: resource.kind,
    }]
  })
}
