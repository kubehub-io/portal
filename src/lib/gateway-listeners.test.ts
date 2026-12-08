import { describe, expect, it } from "vitest"
import {
  autoHostname,
  buildParentRef,
  computeGatewayListeners,
  descriptorForKind,
  hostnameConflictExists,
  type GatewayListenerOption,
} from "@/lib/gateway-listeners"
import type { APIDiscoveryResult } from "@/lib/api/k8s-client"

function readyConditions() {
  return [
    { type: "Accepted", status: "True" },
    { type: "Programmed", status: "True" },
  ]
}

const GATEWAY = {
  metadata: { name: "default-gateway", namespace: "kube-system" },
  spec: {
    listeners: [
      { name: "kubehub-placeholder", hostname: "kubehub.placeholder", port: 80, protocol: "HTTP" },
      { name: "web", hostname: "app.example.com", port: 80, protocol: "HTTP" },
      { name: "not-ready", port: 8080, protocol: "HTTP" },
    ],
  },
  status: {
    listeners: [
      { name: "kubehub-placeholder", conditions: readyConditions() },
      { name: "web", conditions: readyConditions(), supportedKinds: [{ kind: "HTTPRoute" }] },
      { name: "not-ready", conditions: [{ type: "Accepted", status: "False" }] },
    ],
  },
}

function listenerSet(name: string, profile: string, hostname: string) {
  return {
    metadata: {
      name,
      namespace: "kube-system",
      labels: { "gateway.kubehub.io/profile": profile },
    },
    spec: {
      listeners: [{ name: "wildcard-https", hostname, port: 443, protocol: "HTTPS" }],
    },
    status: {
      listeners: [{ name: "wildcard-https", conditions: readyConditions() }],
    },
  }
}

const LOCAL_LISTENER_SET = listenerSet("kubehub-local", "local", "*.ey1a0f.localkube.app")
const PUBLIC_LISTENER_SET = listenerSet("kubehub-public", "public", "*.8oiqix.mykube.app")

describe("computeGatewayListeners", () => {
  it("includes ready gateway listeners and ready ListenerSet listeners", () => {
    const options = computeGatewayListeners([GATEWAY], [LOCAL_LISTENER_SET, PUBLIC_LISTENER_SET])
    expect(options.map((o) => o.id)).toEqual([
      "listenerset:kubehub-local:wildcard-https",
      "listenerset:kubehub-public:wildcard-https",
      "gateway:default-gateway:web",
    ])
  })

  it("filters out the kubehub.placeholder listener", () => {
    const options = computeGatewayListeners([GATEWAY], [])
    expect(options.map((o) => o.listenerName)).not.toContain("kubehub-placeholder")
  })

  it("filters out listeners that are not Accepted and Programmed", () => {
    const options = computeGatewayListeners([GATEWAY], [])
    expect(options.map((o) => o.listenerName)).not.toContain("not-ready")
  })

  it("maps HubGatewayProfile labels to exposure and prefers internal", () => {
    const options = computeGatewayListeners([], [PUBLIC_LISTENER_SET, LOCAL_LISTENER_SET])
    expect(options[0].exposure).toBe("internal")
    expect(options[0].sourceName).toBe("kubehub-local")
    expect(options[1].exposure).toBe("public")
  })

  it("detects wildcard hostnames and extracts the domain", () => {
    const [option] = computeGatewayListeners([], [LOCAL_LISTENER_SET])
    expect(option.isWildcard).toBe(true)
    expect(option.wildcardDomain).toBe("ey1a0f.localkube.app")
  })

  it("returns nothing when nothing is ready", () => {
    expect(computeGatewayListeners([], [])).toEqual([])
    expect(computeGatewayListeners([GATEWAY], []).filter((o) => o.listenerName === "web")).toHaveLength(1)
  })
})

describe("buildParentRef", () => {
  const listenerSetOption: GatewayListenerOption = {
    id: "listenerset:kubehub-local:wildcard-https",
    sourceKind: "ListenerSet",
    sourceName: "kubehub-local",
    sourceNamespace: "kube-system",
    listenerName: "wildcard-https",
    hostname: "*.ey1a0f.localkube.app",
    port: 443,
    protocol: "HTTPS",
    exposure: "internal",
    isWildcard: true,
    wildcardDomain: "ey1a0f.localkube.app",
  }

  it("points at the ListenerSet with a sectionName for picked ListenerSet listeners", () => {
    expect(buildParentRef(listenerSetOption)).toEqual({
      group: "gateway.networking.k8s.io",
      kind: "ListenerSet",
      name: "kubehub-local",
      namespace: "kube-system",
      sectionName: "wildcard-https",
    })
  })

  it("points at the Gateway with a sectionName for direct listeners", () => {
    const [option] = computeGatewayListeners([GATEWAY], [])
    expect(buildParentRef(option)).toEqual({
      group: "gateway.networking.k8s.io",
      kind: "Gateway",
      name: "default-gateway",
      namespace: "kube-system",
      sectionName: "web",
    })
  })
})

describe("autoHostname", () => {
  it("uses the overridden name with the wildcard domain", () => {
    const [option] = computeGatewayListeners([], [LOCAL_LISTENER_SET])
    expect(autoHostname(option, "kagent")).toBe("kagent.ey1a0f.localkube.app")
  })

  it("uses a hardcoded listener hostname as-is", () => {
    const [option] = computeGatewayListeners([GATEWAY], [])
    expect(option.hostname).toBe("app.example.com")
    expect(autoHostname(option, "anything")).toBe("app.example.com")
  })

  it("returns empty when the listener has no hostname", () => {
    const gatewayNoHost = {
      metadata: { name: "default-gateway", namespace: "kube-system" },
      spec: { listeners: [{ name: "web", port: 80, protocol: "HTTP" }] },
      status: { listeners: [{ name: "web", conditions: readyConditions() }] },
    }
    const [option] = computeGatewayListeners([gatewayNoHost], [])
    expect(autoHostname(option, "kagent")).toBe("")
  })
})

describe("hostnameConflictExists", () => {
  const routes = [
    { metadata: { name: "a" }, spec: { hostnames: ["taken.example.com"] } },
    { metadata: { name: "b" }, spec: {} },
  ]

  it("detects a hostname already claimed by another HTTPRoute", () => {
    expect(hostnameConflictExists(routes, "taken.example.com")).toBe(true)
    expect(hostnameConflictExists(routes, "free.example.com")).toBe(false)
    expect(hostnameConflictExists(routes, "")).toBe(false)
  })
})

describe("descriptorForKind", () => {
  const discovery: APIDiscoveryResult = {
    coreVersions: ["v1"],
    groups: [
      {
        name: "gateway.networking.k8s.io",
        versions: [
          { groupVersion: "gateway.networking.k8s.io/v1", version: "v1" },
          { groupVersion: "gateway.networking.k8s.io/v1alpha1", version: "v1alpha1" },
        ],
        preferredVersion: { groupVersion: "gateway.networking.k8s.io/v1", version: "v1" },
        resources: [
          { name: "gateways", singularName: "gateway", kind: "Gateway", namespaced: true, version: "v1" },
          { name: "listenersets", singularName: "listenerset", kind: "ListenerSet", namespaced: true, version: "v1alpha1" },
        ],
      },
    ],
  }

  it("resolves the served version from discovery instead of the fallback", () => {
    expect(
      descriptorForKind(discovery, "ListenerSet", {
        group: "gateway.networking.k8s.io",
        version: "v1",
        resource: "listenersets",
      }),
    ).toEqual({ group: "gateway.networking.k8s.io", version: "v1alpha1", resource: "listenersets" })
  })

  it("falls back when discovery is unavailable", () => {
    const fallback = { group: "gateway.networking.k8s.io", version: "v1", resource: "gateways" }
    expect(descriptorForKind(undefined, "Gateway", fallback)).toEqual(fallback)
  })
})
