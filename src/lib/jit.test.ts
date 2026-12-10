import { describe, expect, it } from "vitest"
import {
  getJitClusterName,
  getJitRoleRef,
  isJitTokenExpired,
  parseJitRequestToken,
  validateJitMaxRenew,
} from "@/lib/jit"

function makeToken(payload: Record<string, unknown>): string {
  const b64url = (value: unknown) =>
    Buffer.from(JSON.stringify(value), "utf8").toString("base64url")
  return `${b64url({ alg: "none", typ: "JWT" })}.${b64url(payload)}.signature`
}

describe("parseJitRequestToken", () => {
  it("reads the snake_case claims shown in the approval flyout", () => {
    const exp = Math.floor(Date.now() / 1000) + 600
    const claims = parseJitRequestToken(
      makeToken({
        iss: "kubehubjit",
        jit: true,
        azp: "my-agent",
        service_account: "default/e2e-sa",
        role: "pod-reader",
        cluster_name: "demo-cluster",
        namespace: "production",
        request_id: "req-1",
        exp,
      }),
    )

    expect(claims).toMatchObject({
      azp: "my-agent",
      serviceAccount: "default/e2e-sa",
      role: "pod-reader",
      clusterRole: undefined,
      clusterName: "demo-cluster",
      namespace: "production",
      requestId: "req-1",
      expiresAt: exp,
    })
    expect(getJitRoleRef(claims!)).toEqual({ kind: "Role", name: "pod-reader" })
    expect(getJitClusterName(claims!)).toBe("demo-cluster")
    expect(isJitTokenExpired(claims!)).toBe(false)
  })

  it("accepts camelCase aliases and a clusterRole instead of a role", () => {
    const claims = parseJitRequestToken(
      makeToken({
        source: "ci-bot",
        serviceAccount: "kube-system/deployer",
        clusterRole: "cluster-admin",
        clusterName: "staging",
        cluster_id: "abc123",
      }),
    )

    expect(claims).toMatchObject({
      azp: "ci-bot",
      serviceAccount: "kube-system/deployer",
      clusterRole: "cluster-admin",
      clusterName: "staging",
    })
    expect(getJitRoleRef(claims!)).toEqual({ kind: "ClusterRole", name: "cluster-admin" })
  })

  it("falls back to cluster_id when cluster_name is absent", () => {
    const claims = parseJitRequestToken(makeToken({ cluster_id: "snow123" }))
    expect(getJitClusterName(claims!)).toBe("snow123")
  })

  it("detects expired tokens", () => {
    const claims = parseJitRequestToken(
      makeToken({ exp: Math.floor(Date.now() / 1000) - 60 }),
    )
    expect(isJitTokenExpired(claims!)).toBe(true)
  })

  it("returns null for malformed tokens", () => {
    expect(parseJitRequestToken("")).toBeNull()
    expect(parseJitRequestToken(null)).toBeNull()
    expect(parseJitRequestToken(undefined)).toBeNull()
    expect(parseJitRequestToken("not-a-jwt")).toBeNull()
    expect(parseJitRequestToken("a.b.c")).toBeNull()
  })
})

describe("validateJitMaxRenew", () => {
  it("accepts 0 through 10", () => {
    expect(validateJitMaxRenew("0")).toBeNull()
    expect(validateJitMaxRenew("10")).toBeNull()
    expect(validateJitMaxRenew(" 3 ")).toBeNull()
  })

  it("rejects out-of-range and non-integer values", () => {
    expect(validateJitMaxRenew("11")).not.toBeNull()
    expect(validateJitMaxRenew("-1")).not.toBeNull()
    expect(validateJitMaxRenew("")).not.toBeNull()
    expect(validateJitMaxRenew("2.5")).not.toBeNull()
    expect(validateJitMaxRenew("soon")).not.toBeNull()
  })
})
