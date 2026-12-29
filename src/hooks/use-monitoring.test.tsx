import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useActiveAlerts, useDismissAlert } from "@/hooks/use-monitoring"
import { useAuthStore } from "@/stores/auth-store"
import { createSilence, listAlerts } from "@/lib/api/monitoring"
import type { Alert } from "@/lib/api/monitoring"

vi.mock("@/lib/api/monitoring", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/monitoring")>()),
  listAlerts: vi.fn(),
  createSilence: vi.fn(),
}))

const listAlertsMock = vi.mocked(listAlerts)
const createSilenceMock = vi.mocked(createSilence)

function tokenWithClaims(claims: Record<string, unknown>): string {
  const b64 = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url")
  return `${b64({ alg: "none" })}.${b64(claims)}.signature`
}

function alert(name: string): Alert {
  return {
    labels: { alertname: name, severity: "critical" },
    status: { state: "active" },
    startsAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + 3_600_000).toISOString(),
  }
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

describe("useActiveAlerts polling", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    useAuthStore.setState({ accessToken: "token", isAuthenticated: true, clearTokens: () => {} })
    listAlertsMock.mockReset()
    createSilenceMock.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("fetches once on mount", async () => {
    listAlertsMock.mockResolvedValue([alert("NodeDown")])
    const { result } = renderHook(() => useActiveAlerts(), { wrapper })
    await waitFor(() => expect(result.current.alerts).toHaveLength(1))
    expect(listAlertsMock).toHaveBeenCalledTimes(1)
  })

  it("keeps polling every two minutes", async () => {
    listAlertsMock.mockResolvedValue([alert("NodeDown")])
    renderHook(() => useActiveAlerts(), { wrapper })
    await waitFor(() => expect(listAlertsMock).toHaveBeenCalledTimes(1))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(119_000)
    })
    expect(listAlertsMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    await waitFor(() => expect(listAlertsMock).toHaveBeenCalledTimes(2))

    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000)
    })
    await waitFor(() => expect(listAlertsMock).toHaveBeenCalledTimes(3))
  })

  it("keeps polling while the tab is in the background", async () => {
    listAlertsMock.mockResolvedValue([alert("NodeDown")])
    renderHook(() => useActiveAlerts(), { wrapper })
    await waitFor(() => expect(listAlertsMock).toHaveBeenCalledTimes(1))

    // refetchOnWindowFocus is disabled app wide, so background polling is the
    // only thing that keeps this list fresh.
    document.dispatchEvent(new Event("visibilitychange"))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000)
    })
    await waitFor(() => expect(listAlertsMock).toHaveBeenCalledTimes(2))
  })

  it("dismisses an alert with a silence created by the signed-in user", async () => {
    useAuthStore.setState({
      accessToken: tokenWithClaims({ sub: "u1", email: "alice@example.test" }),
      isAuthenticated: true,
      clearTokens: () => {},
    })
    listAlertsMock.mockResolvedValue([alert("NodeDown")])
    createSilenceMock.mockResolvedValue({ silenceID: "silence-1" })
    const { result } = renderHook(() => ({ alerts: useActiveAlerts(), dismiss: useDismissAlert() }), {
      wrapper,
    })
    await waitFor(() => expect(result.current.alerts.alerts).toHaveLength(1))

    await act(async () => {
      await result.current.dismiss.mutateAsync(alert("NodeDown"))
    })

    expect(createSilenceMock).toHaveBeenCalledWith(
      expect.objectContaining({
        createdBy: "alice@example.test",
        matchers: expect.arrayContaining([
          { name: "alertname", value: "NodeDown", isRegex: false, isEqual: true },
        ]),
      }),
    )
  })

  it("surfaces alerts that appear on a later poll", async () => {
    listAlertsMock.mockResolvedValueOnce([]).mockResolvedValue([alert("NodeDown")])
    const { result } = renderHook(() => useActiveAlerts(), { wrapper })
    await waitFor(() => expect(listAlertsMock).toHaveBeenCalledTimes(1))
    expect(result.current.alerts).toHaveLength(0)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000)
    })
    await waitFor(() => expect(result.current.alerts).toHaveLength(1))
  })
})
