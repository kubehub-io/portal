import { beforeEach, describe, expect, it } from "vitest"
import {
  RETURN_URL_STORAGE_KEY,
  consumeReturnUrl,
  sanitizeReturnUrl,
  stashReturnUrl,
} from "@/lib/auth/return-url"

describe("sanitizeReturnUrl", () => {
  it("keeps same-origin deep links including their query string", () => {
    expect(sanitizeReturnUrl("/dashboard/jitApprove?clusterName=mcp2&requestId=abc123")).toBe(
      "/dashboard/jitApprove?clusterName=mcp2&requestId=abc123",
    )
    expect(sanitizeReturnUrl("/settings/personal-access-tokens")).toBe(
      "/settings/personal-access-tokens",
    )
    expect(sanitizeReturnUrl("/rules?namespace=platform")).toBe("/rules?namespace=platform")
    expect(sanitizeReturnUrl("/dashboard/shellcommand?command=a2N0cw==")).toBe(
      "/dashboard/shellcommand?command=a2N0cw==",
    )
    expect(sanitizeReturnUrl("/dashboard/yamlapply?content=YXBwOg==")).toBe(
      "/dashboard/yamlapply?content=YXBwOg==",
    )
  })

  it("rejects open-redirect and loop targets", () => {
    expect(sanitizeReturnUrl("https://evil.example.com/dashboard")).toBeNull()
    expect(sanitizeReturnUrl("//evil.example.com/dashboard")).toBeNull()
    expect(sanitizeReturnUrl("/\\evil.example.com")).toBeNull()
    expect(sanitizeReturnUrl("dashboard")).toBeNull()
    expect(sanitizeReturnUrl("/")).toBeNull()
    expect(sanitizeReturnUrl("/auth/callback?code=abc&state=xyz")).toBeNull()
    expect(sanitizeReturnUrl("")).toBeNull()
    expect(sanitizeReturnUrl(null)).toBeNull()
    expect(sanitizeReturnUrl(undefined)).toBeNull()
  })
})

describe("stash/consumeReturnUrl", () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it("round-trips a stashed deep link exactly once", () => {
    stashReturnUrl("/dashboard/jitApprove?clusterName=mcp2&requestId=abc")
    expect(sessionStorage.getItem(RETURN_URL_STORAGE_KEY)).toBe(
      "/dashboard/jitApprove?clusterName=mcp2&requestId=abc",
    )
    expect(consumeReturnUrl()).toBe("/dashboard/jitApprove?clusterName=mcp2&requestId=abc")
    expect(consumeReturnUrl()).toBeNull()
  })

  it("does not store unsafe targets", () => {
    stashReturnUrl("https://evil.example.com/")
    expect(consumeReturnUrl()).toBeNull()
    stashReturnUrl("/")
    expect(consumeReturnUrl()).toBeNull()
  })
})
