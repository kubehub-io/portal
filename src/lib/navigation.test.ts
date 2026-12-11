import { describe, expect, it } from "vitest"
import { getGatewayNavItems } from "@/lib/navigation"
import {
  availableResourceTypeNavIds,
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

describe("getGatewayNavItems", () => {
  it("only adds Gateway API resource pages when the Gateway CR is discovered", () => {
    expect(getGatewayNavItems()).toEqual([])
    expect(getGatewayNavItems(gatewayDiscovery([
      { name: "httproutes", kind: "HTTPRoute" },
    ]))).toEqual([])
  })

  it("returns discovered Gateway resources, linking HttpRoute to its curated page", () => {
    const items = getGatewayNavItems(gatewayDiscovery([
      { name: "gateways", kind: "Gateway" },
      { name: "httproutes", kind: "HTTPRoute" },
    ]))

    expect(items.map(({ label }) => label)).toEqual(["HttpRoute", "Gateway", "HubGatewayProfile"])
    expect(items.map(({ href }) => href)).toEqual([
      "/dashboard/httproutes",
      "/dashboard/custom-resources?type=gateway.networking.k8s.io%2Fv1%2FGateway",
      "/dashboard/custom-resources?type=gateway.kubehub.io%2Fv1alpha1%2FHubGatewayProfile",
    ])
  })
})

describe("group icons", () => {
  it("resolves a built-in favorite to its sidebar group", () => {
    expect(getNavGroupIdForItemId("pods")).toBe("workloads")
    expect(getNavGroupIdForItemId("clusters")).toBe("control-plane")
    expect(getNavGroupIdForItemId("secrets")).toBe("config")
    expect(groupIconIdForFavorite({ id: "pods" })).toBe("workloads")
    expect(groupIconIdForFavorite({ id: "persistentvolumeclaims" })).toBe("storage")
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
