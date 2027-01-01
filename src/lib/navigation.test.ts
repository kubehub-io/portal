import { describe, expect, it } from "vitest"
import {
  availableResourceTypeNavIds,
  getGroupResourceItems,
  getNavGroupIdForItemId,
  getNavItem,
  getNavItemForPlural,
  groupIconIdForFavorite,
  isNavItemActive,
  NAV_ITEMS,
  resourceTypeFavoriteAvailability,
  resourceTypeHref,
  resourceTypeNavId,
} from "@/lib/navigation"
import type { APIDiscoveryResult } from "@/lib/api/k8s-client"

describe("navigation registry", () => {
  it("has unique ids", () => {
    const ids = NAV_ITEMS.map((i) => i.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("routes every tab under /dashboard", () => {
    for (const item of NAV_ITEMS) {
      expect(item.href.startsWith("/dashboard/")).toBe(true)
    }
  })

  it("matches nested routes but not sibling prefixes", () => {
    const pods = getNavItem("pods")!
    expect(isNavItemActive("/dashboard/workloads/pods", pods)).toBe(true)
    expect(isNavItemActive("/dashboard/workloads/pods/abc", pods)).toBe(true)
    expect(isNavItemActive("/dashboard/workloads", pods)).toBe(false)
  })

  it("resolves curated pages from their API plural", () => {
    expect(getNavItemForPlural("pods")?.id).toBe("pods")
    expect(getNavItemForPlural("persistentvolumeclaims")?.id).toBe("persistentvolumeclaims")
    expect(getNavItemForPlural("widgets")).toBeUndefined()
  })

  it("keeps control-plane resources out of the Kubernetes resource catalog", () => {
    expect(getNavItem("clusters")?.k8sPlural).toBeUndefined()
    expect(getNavItem("nodes")?.k8sPlural).toBe("nodes")
  })

  it("no longer exposes the retired AppIngress, Shell, Apply or All Resources tabs", () => {
    expect(getNavItem("appingresses")).toBeUndefined()
    expect(getNavItem("shell")).toBeUndefined()
    expect(getNavItem("apply")).toBeUndefined()
    expect(getNavItem("all-resources")).toBeUndefined()
  })
})

describe("resource type links", () => {
  it("links CRD entries to the generic viewer with the type preselected", () => {
    expect(resourceTypeHref({ group: "kube.example.com", version: "v1", kind: "Widget" })).toBe(
      "/dashboard/custom-resources?type=kube.example.com%2Fv1%2FWidget",
    )
  })

  it("namespaces core types as core", () => {
    expect(resourceTypeHref({ group: "", version: "v1", kind: "Pod" })).toBe(
      "/dashboard/custom-resources?type=core%2Fv1%2FPod",
    )
    expect(resourceTypeNavId("core/v1/Pod")).toBe("crd:core/v1/Pod")
  })
})

function gatewayDiscovery(resources: { name: string; kind: string }[]): APIDiscoveryResult {
  const version = "v1"
  const groupVersion = `gateway.networking.k8s.io/${version}`
  return {
    coreVersions: ["v1"],
    groups: [
      {
        name: "gateway.networking.k8s.io",
        versions: [{ groupVersion, version }],
        preferredVersion: { groupVersion, version },
        resources: resources.map((resource) => ({
          ...resource,
          singularName: resource.kind.toLowerCase(),
          namespaced: true,
          version,
        })),
      },
      {
        name: "gateway.kubehub.io",
        versions: [{ groupVersion: "gateway.kubehub.io/v1alpha1", version: "v1alpha1" }],
        preferredVersion: { groupVersion: "gateway.kubehub.io/v1alpha1", version: "v1alpha1" },
        resources: [{
          name: "hubgatewayprofiles",
          singularName: "hubgatewayprofile",
          kind: "HubGatewayProfile",
          namespaced: true,
          version: "v1alpha1",
        }],
      },
    ],
  }
}

function discoveryWith(groups: Record<string, { name: string; kind: string }[]>): APIDiscoveryResult {
  return {
    coreVersions: groups[""] ? ["v1"] : [],
    groups: Object.entries(groups).map(([name, resources]) => {
      const version = name === "gateway.kubehub.io" ? "v1alpha1" : "v1"
      const groupVersion = name ? `${name}/${version}` : version
      return {
        name,
        versions: [{ groupVersion, version }],
        preferredVersion: { groupVersion, version },
        resources: resources.map((resource) => ({
          ...resource,
          singularName: resource.kind.toLowerCase(),
          namespaced: true,
          version,
        })),
      }
    }),
  }
}

describe("getGroupResourceItems", () => {
  it("returns nothing before discovery loads", () => {
    expect(getGroupResourceItems()).toEqual([])
  })

  it("puts Gateway API types in the Gateway group, linking HttpRoute to its curated page", () => {
    const items = getGroupResourceItems(gatewayDiscovery([
      { name: "gateways", kind: "Gateway" },
      { name: "httproutes", kind: "HTTPRoute" },
    ]))

    const gateway = items.filter((entry) => entry.groupId === "gateway")
    expect(gateway.map(({ item }) => item.label)).toEqual(["Gateway", "HTTPRoute"])
    expect(gateway.map(({ item }) => item.href)).toEqual([
      "/dashboard/custom-resources?type=gateway.networking.k8s.io%2Fv1%2FGateway",
      "/dashboard/httproutes",
    ])
    const network = items.filter((entry) => entry.groupId === "network")
    expect(network.map(({ item }) => item.label)).toEqual(["HubGatewayProfile"])
  })

  it("lists FluxCD types whenever served, with no operator toggle", () => {
    const discovery = discoveryWith({
      "source.toolkit.fluxcd.io": [{ name: "gitrepositories", kind: "GitRepository" }],
      "helm.toolkit.fluxcd.io": [{ name: "helmreleases", kind: "HelmRelease" }],
    })
    const labels = getGroupResourceItems(discovery).filter((e) => e.groupId === "fluxcd").map((e) => e.item.label)
    expect(labels).toEqual(["GitRepository", "HelmRelease"])
  })

  it("shows Sandbox types, including extensions, only when agent-sandbox is enabled", () => {
    const discovery = discoveryWith({
      "agents.x-k8s.io": [{ name: "sandboxes", kind: "Sandbox" }],
      "extensions.agents.x-k8s.io": [{ name: "sandboxclaims", kind: "SandboxClaim" }],
    })
    expect(getGroupResourceItems(discovery).filter((e) => e.groupId === "sandbox")).toEqual([])
    const items = getGroupResourceItems(discovery, ["agent-sandbox"]).filter((e) => e.groupId === "sandbox")
    expect(items.map((e) => e.item.label)).toEqual(["Sandbox", "SandboxClaim"])
  })

  it("shows Postgres types only when cnpg is enabled", () => {
    const discovery = discoveryWith({
      "postgresql.cnpg.io": [{ name: "clusters", kind: "Cluster" }],
    })
    expect(getGroupResourceItems(discovery).filter((e) => e.groupId === "postgres")).toEqual([])
    const items = getGroupResourceItems(discovery, ["cnpg"]).filter((e) => e.groupId === "postgres")
    expect(items.map((e) => e.item.label)).toEqual(["Cluster"])
  })

  it("shows Valkey types only when valkey is enabled", () => {
    const discovery = discoveryWith({
      "valkey.io": [
        { name: "valkeyclusters", kind: "ValkeyCluster" },
        { name: "valkeynodes", kind: "ValkeyNode" },
      ],
    })
    expect(getGroupResourceItems(discovery).filter((e) => e.groupId === "valkey")).toEqual([])
    const items = getGroupResourceItems(discovery, ["valkey"]).filter((e) => e.groupId === "valkey")
    expect(items.map((e) => e.item.label)).toEqual(["ValkeyCluster", "ValkeyNode"])
    expect(items.map((e) => e.item.href)).toEqual([
      "/dashboard/custom-resources?type=valkey.io%2Fv1%2FValkeyCluster",
      "/dashboard/custom-resources?type=valkey.io%2Fv1%2FValkeyNode",
    ])
  })

  it("shows cert-manager types, including acme, only when cert-manager is enabled", () => {
    const discovery = discoveryWith({
      "cert-manager.io": [
        { name: "certificates", kind: "Certificate" },
        { name: "issuers", kind: "Issuer" },
      ],
      "acme.cert-manager.io": [{ name: "orders", kind: "Order" }],
    })
    expect(getGroupResourceItems(discovery).filter((e) => e.groupId === "cert-manager")).toEqual([])
    const items = getGroupResourceItems(discovery, ["cert-manager"]).filter((e) => e.groupId === "cert-manager")
    expect(items.map((e) => e.item.label)).toEqual(["Certificate", "Issuer", "Order"])
  })

  it("fills Storage, Network, Security and Configuration with the requested kinds", () => {
    const discovery = discoveryWith({
      "": [
        { name: "endpoints", kind: "Endpoints" },
        { name: "serviceaccounts", kind: "ServiceAccount" },
      ],
      "storage.k8s.io": [{ name: "storageclasses", kind: "StorageClass" }],
      "rbac.authorization.k8s.io": [
        { name: "roles", kind: "Role" },
        { name: "clusterroles", kind: "ClusterRole" },
        { name: "rolebindings", kind: "RoleBinding" },
        { name: "clusterrolebindings", kind: "ClusterRoleBinding" },
      ],
      "node.k8s.io": [{ name: "runtimeclasses", kind: "RuntimeClass" }],
      "coordination.k8s.io": [{ name: "leases", kind: "Lease" }],
    })
    const byGroup = (id: string) => getGroupResourceItems(discovery).filter((e) => e.groupId === id).map((e) => e.item.label)
    expect(byGroup("storage")).toEqual(["StorageClass"])
    expect(byGroup("network")).toEqual(["Endpoints"])
    expect(byGroup("security")).toEqual(["ServiceAccount", "Role", "ClusterRole", "RoleBinding", "ClusterRoleBinding"])
    expect(byGroup("config")).toEqual(["RuntimeClass", "Lease"])
  })
})

describe("standalone tabs", () => {
  it("keeps Namespaces and Events out of the Control Plane group", () => {
    expect(getNavGroupIdForItemId("namespaces")).toBeUndefined()
    expect(getNavGroupIdForItemId("events")).toBeUndefined()
    expect(getNavItem("namespaces")).toBeDefined()
    expect(getNavItem("events")).toBeDefined()
    expect(NAV_ITEMS).toEqual(expect.arrayContaining([getNavItem("namespaces"), getNavItem("events")]))
  })
})

describe("group icons", () => {
  it("resolves a built-in favorite to its sidebar group", () => {
    expect(getNavGroupIdForItemId("pods")).toBe("workloads")
    expect(getNavGroupIdForItemId("clusters")).toBe("control-plane")
    expect(getNavGroupIdForItemId("secrets")).toBe("config")
    expect(groupIconIdForFavorite({ id: "pods" })).toBe("workloads")
    expect(groupIconIdForFavorite({ id: "persistentvolumeclaims" })).toBe("storage")
    // Standalone tabs carry their own icon.
    expect(groupIconIdForFavorite({ id: "namespaces" })).toBe("namespaces")
    expect(groupIconIdForFavorite({ id: "events" })).toBe("events")
  })

  it("resolves a resource-type favorite to its system group by API group", () => {
    expect(groupIconIdForFavorite({
      id: "crd:source.toolkit.fluxcd.io/v1/GitRepository",
      group: "source.toolkit.fluxcd.io",
      version: "v1",
      kind: "GitRepository",
    })).toBe("fluxcd")
    expect(groupIconIdForFavorite({
      id: "crd:postgresql.cnpg.io/v1/Cluster",
      group: "postgresql.cnpg.io",
      version: "v1",
      kind: "Cluster",
    })).toBe("cnpg")
    expect(groupIconIdForFavorite({
      id: "crd:agents.x-k8s.io/v1beta1/Sandbox",
      group: "agents.x-k8s.io",
      version: "v1beta1",
      kind: "Sandbox",
    })).toBe("agent-sandbox")
    expect(groupIconIdForFavorite({
      id: "crd:cert-manager.io/v1/Certificate",
      group: "cert-manager.io",
      version: "v1",
      kind: "Certificate",
    })).toBe("cert-manager")
    expect(groupIconIdForFavorite({
      id: "crd:valkey.io/v1beta1/ValkeyCluster",
      group: "valkey.io",
      version: "v1beta1",
      kind: "ValkeyCluster",
    })).toBe("valkey")
  })

  it("falls back to the generic group icon for unknown resource types", () => {
    expect(groupIconIdForFavorite({
      id: "crd:example.com/v1/Widget",
      group: "example.com",
      version: "v1",
      kind: "Widget",
    })).toBe("other")
    expect(groupIconIdForFavorite({ id: "custom-resources" })).toBe("other")
  })
})

describe("resource type favorite availability", () => {
  const discovery = gatewayDiscovery([{ name: "widgets", kind: "Widget" }])
  const availableIds = availableResourceTypeNavIds(discovery)
  const widgetFavorite = { id: "crd:gateway.networking.k8s.io/v1/Widget" }
  const gadgetFavorite = { id: "crd:example.com/v1/Gadget" }

  it("collects the nav ids discovery serves, and stays unknown before it loads", () => {
    expect(availableResourceTypeNavIds()).toBeNull()
    expect(availableIds).toEqual(new Set([
      "crd:gateway.networking.k8s.io/v1/Widget",
      "crd:gateway.kubehub.io/v1alpha1/HubGatewayProfile",
    ]))
  })

  it("keeps a favorite reachable when the cluster serves its resource type", () => {
    expect(resourceTypeFavoriteAvailability(widgetFavorite, availableIds, false)).toEqual({ unreachable: false })
  })

  it("disables a favorite whose resource type the switched-to cluster lacks", () => {
    expect(resourceTypeFavoriteAvailability(gadgetFavorite, availableIds, false)).toEqual({
      unreachable: true,
      reason: "Not available on this cluster",
    })
  })

  it("does not disable favorites while discovery is unknown", () => {
    expect(resourceTypeFavoriteAvailability(gadgetFavorite, null, false)).toEqual({ unreachable: false })
  })

  it("disables favorites on a stopped cluster even when the type exists", () => {
    expect(resourceTypeFavoriteAvailability(widgetFavorite, availableIds, true)).toEqual({
      unreachable: true,
      reason: "Cluster is stopped",
    })
    expect(resourceTypeFavoriteAvailability(widgetFavorite, null, true).unreachable).toBe(true)
  })

  it("leaves built-in favorites to nav availability", () => {
    expect(resourceTypeFavoriteAvailability({ id: "pods" }, new Set<string>(), true)).toEqual({ unreachable: false })
  })
})
