import { describe, expect, it } from "vitest"
import { systemIconIdForApiGroup } from "@/lib/group-icon"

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
  })

  it("returns undefined for plain Kubernetes and unknown groups", () => {
    expect(systemIconIdForApiGroup("apps")).toBeUndefined()
    expect(systemIconIdForApiGroup("gateway.networking.k8s.io")).toBeUndefined()
    expect(systemIconIdForApiGroup("core")).toBeUndefined()
    expect(systemIconIdForApiGroup("")).toBeUndefined()
    expect(systemIconIdForApiGroup(undefined)).toBeUndefined()
    expect(systemIconIdForApiGroup("notfluxcd.io")).toBeUndefined()
    expect(systemIconIdForApiGroup("fakecnpg.io")).toBeUndefined()
    expect(systemIconIdForApiGroup("fakeagents.x-k8s.io")).toBeUndefined()
  })
})
