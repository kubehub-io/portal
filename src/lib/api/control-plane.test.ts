import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/api/http", () => ({
  authFetch: vi.fn(),
  asItemList: async (res: Response) => {
    const data = (await res.json()) as unknown[] | { items?: unknown[] }
    return Array.isArray(data) ? data : (data.items ?? [])
  },
}))

import { authFetch } from "@/lib/api/http"
import {
  approveElevatedPermission,
  createElevatedPermission,
  createPersonalAccessToken,
  listPersonalAccessTokens,
  renewElevatedPermission,
  revokePersonalAccessToken,
  statusElevatedPermission,
} from "@/lib/api/control-plane"

const authFetchMock = vi.mocked(authFetch)

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response
}

beforeEach(() => {
  authFetchMock.mockReset()
})

describe("personal access tokens", () => {
  it("lists tokens from the global endpoint", async () => {
    const tokens = [{ id: "pat-1", name: "ci" }]
    authFetchMock.mockResolvedValue(jsonResponse(tokens))

    await expect(listPersonalAccessTokens()).resolves.toEqual(tokens)
    expect(authFetchMock).toHaveBeenCalledWith("/apis/v202611/personalAccessTokens")
  })

  it("creates a token with name, permissions and expiration", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({ id: "pat-1", token: "secret" }))

    await createPersonalAccessToken({
      name: "ci",
      permissions: ["cluster:create"],
      expiresAt: "2027-01-01T00:00:00.000Z",
    })

    expect(authFetchMock).toHaveBeenCalledWith("/apis/v202611/personalAccessTokens", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "ci",
        permissions: ["cluster:create"],
        expiresAt: "2027-01-01T00:00:00.000Z",
      }),
    })
  })

  it("revokes a token by encoded id", async () => {
    authFetchMock.mockResolvedValue(jsonResponse(null))

    await revokePersonalAccessToken("pat/1")

    expect(authFetchMock).toHaveBeenCalledWith("/apis/v202611/personalAccessTokens/pat%2F1", {
      method: "DELETE",
    })
  })
})

describe("elevated permissions", () => {
  it("creates a request on the named cluster", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({ id: "req-1", status: "pending" }))

    await createElevatedPermission("demo cluster", {
      source: "agent",
      tenantId: "t1",
      serviceAccount: "default/sa",
      userId: "u1",
      role: "reader",
      namespace: "default",
    })

    expect(authFetchMock).toHaveBeenCalledWith(
      "/apis/v202611/clusters/demo%20cluster/elevatedPermission",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "agent",
          tenantId: "t1",
          serviceAccount: "default/sa",
          userId: "u1",
          role: "reader",
          namespace: "default",
        }),
      },
    )
  })

  it("approves a request by id with the chosen validFor and maxRenew", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({ id: "req 1", status: "approved" }))

    await approveElevatedPermission("demo cluster", "req 1", {
      validFor: "10m",
      maxRenew: 2,
    })

    expect(authFetchMock).toHaveBeenCalledWith(
      "/apis/v202611/clusters/demo%20cluster/elevatedPermission/req%201/approve",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ validFor: "10m", maxRenew: 2 }),
      },
    )
  })

  it("sends an empty body when approving with defaults", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({ status: "approved" }))

    await approveElevatedPermission("demo", "req-1")

    expect(authFetchMock).toHaveBeenCalledWith(
      "/apis/v202611/clusters/demo/elevatedPermission/req-1/approve",
      expect.objectContaining({ method: "POST", body: "{}" }),
    )
  })

  it("reads status and renews by id", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({}))

    await statusElevatedPermission("demo", "req 1")
    expect(authFetchMock).toHaveBeenLastCalledWith(
      "/apis/v202611/clusters/demo/elevatedPermission/req%201/status",
    )

    await renewElevatedPermission("demo", "req-1")
    expect(authFetchMock).toHaveBeenLastCalledWith(
      "/apis/v202611/clusters/demo/elevatedPermission/req-1/renew",
      expect.objectContaining({ method: "POST" }),
    )
  })
})
