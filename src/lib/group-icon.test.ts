import { describe, expect, it } from "vitest"
import { groupIconIdForApiGroup, systemIconIdForApiGroup } from "@/lib/group-icon"

describe("systemIconIdForApiGroup", () => {
  it("recognizes the systems Portal depends on, by every API group they serve", () => {
    expect(systemIconIdForApiGroup("source.toolkit.fluxcd.io")).toBe("fluxcd")
    expect(systemIconIdForApiGroup("kustomize.toolkit.fluxcd.io")).toBe("fluxcd")
    expect(systemIconIdForApiGroup("gitops.fluxcd.io")).toBe("fluxcd")
    expect(systemIconIdForApiGroup("postgresql.cnpg.io")).toBe("cnpg")
    expect(systemIconIdForApiGroup("agents.x-k8s.io")).toBe("agent-sandbox")
    expect(systemIconIdForApiGroup("extensions.agents.x-k8s.io")).toBe("agent-sandbox")
    expect(systemIconIdForApiGroup("cert-manager.io")).toBe("cert-manager")
    expect(systemIconIdForApiGroup("acme.cert-manager.io")).toBe("cert-manager")
    expect(systemIconIdForApiGroup("valkey.io")).toBe("valkey")
    expect(systemIconIdForApiGroup("cache.valkey.io")).toBe("valkey")
  })

  it("maps discovered API groups to the sidebar group that lists them", () => {
    expect(groupIconIdForApiGroup("gateway.networking.k8s.io")).toBe("gateway")
    expect(groupIconIdForApiGroup("gateway.kubehub.io")).toBe("gateway")
    expect(groupIconIdForApiGroup("rbac.authorization.k8s.io")).toBe("security")
    expect(groupIconIdForApiGroup("storage.k8s.io")).toBe("storage")
    expect(groupIconIdForApiGroup("node.k8s.io")).toBe("config")
    expect(groupIconIdForApiGroup("coordination.k8s.io")).toBe("config")
    // System marks still win.
    expect(groupIconIdForApiGroup("agents.x-k8s.io")).toBe("agent-sandbox")
    expect(groupIconIdForApiGroup("postgresql.cnpg.io")).toBe("cnpg")
  })

  it("returns undefined for plain Kubernetes and unknown groups", () => {
    expect(groupIconIdForApiGroup("example.com")).toBeUndefined()
    expect(groupIconIdForApiGroup("core")).toBeUndefined()
    expect(groupIconIdForApiGroup(undefined)).toBeUndefined()
    expect(systemIconIdForApiGroup("apps")).toBeUndefined()
    expect(systemIconIdForApiGroup("gateway.networking.k8s.io")).toBeUndefined()
    expect(systemIconIdForApiGroup("core")).toBeUndefined()
    expect(systemIconIdForApiGroup("")).toBeUndefined()
    expect(systemIconIdForApiGroup(undefined)).toBeUndefined()
    expect(systemIconIdForApiGroup("notfluxcd.io")).toBeUndefined()
    expect(systemIconIdForApiGroup("fakevalkey.io")).toBeUndefined()
    expect(systemIconIdForApiGroup("fakecnpg.io")).toBeUndefined()
    expect(systemIconIdForApiGroup("fakeagents.x-k8s.io")).toBeUndefined()
  })
})
