import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { ReactNode } from "react"
import {
  useActiveAlerts,
  useCreateTelegramLink,
  useDismissAlert,
  useTelegramLinked,
  useUnlinkSlack,
  useUnlinkTelegram,
} from "@/hooks/use-monitoring"
import { useAuthStore } from "@/stores/auth-store"
import {
  createSilence,
  createSlackUnlink,
  createTelegramLink,
  createTelegramUnlink,
  getTelegramLinked,
  listAlerts,
} from "@/lib/api/monitoring"
import type { Alert } from "@/lib/api/monitoring"

vi.mock("@/lib/api/monitoring", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/monitoring")>()),
  listAlerts: vi.fn(),
  createSilence: vi.fn(),
  getTelegramLinked: vi.fn(),
  createTelegramLink: vi.fn(),
  createTelegramUnlink: vi.fn(),
  createSlackUnlink: vi.fn(),
}))

const listAlertsMock = vi.mocked(listAlerts)
const createSilenceMock = vi.mocked(createSilence)
const getTelegramLinkedMock = vi.mocked(getTelegramLinked)
const createTelegramLinkMock = vi.mocked(createTelegramLink)
const createTelegramUnlinkMock = vi.mocked(createTelegramUnlink)
const createSlackUnlinkMock = vi.mocked(createSlackUnlink)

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

describe("useTelegramLinked polling", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    useAuthStore.setState({ accessToken: "token", isAuthenticated: true, clearTokens: () => {} })
    getTelegramLinkedMock.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("polls every two seconds until linked, then stops", async () => {
    getTelegramLinkedMock.mockResolvedValueOnce(false).mockResolvedValue(true)
    const { result } = renderHook(() => useTelegramLinked({ enabled: true }), { wrapper })
    await waitFor(() => expect(getTelegramLinkedMock).toHaveBeenCalledTimes(1))
    expect(result.current.data).toBe(false)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_900)
    })
    expect(getTelegramLinkedMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    await waitFor(() => expect(result.current.data).toBe(true))
    expect(getTelegramLinkedMock).toHaveBeenCalledTimes(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(getTelegramLinkedMock).toHaveBeenCalledTimes(2)
  })

  it("does not poll while disabled", async () => {
    getTelegramLinkedMock.mockResolvedValue(false)
    renderHook(() => useTelegramLinked({ enabled: false }), { wrapper })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(getTelegramLinkedMock).not.toHaveBeenCalled()
  })

  it("stops polling on unmount", async () => {
    getTelegramLinkedMock.mockResolvedValue(false)
    const { unmount } = renderHook(() => useTelegramLinked({ enabled: true }), { wrapper })
    await waitFor(() => expect(getTelegramLinkedMock).toHaveBeenCalledTimes(1))

    unmount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(getTelegramLinkedMock).toHaveBeenCalledTimes(1)
  })
})

describe("telegram link mutations", () => {
  beforeEach(() => {
    useAuthStore.setState({ accessToken: "token", isAuthenticated: true, clearTokens: () => {} })
    createTelegramLinkMock.mockReset()
    createTelegramUnlinkMock.mockReset()
    createSlackUnlinkMock.mockReset()
  })

  it("creates a telegram link", async () => {
    const link = {
      code: "0123456789abcdef0123456789abcdef",
      expires_at: "2026-09-27T18:00:00Z",
      bot_username: "kubehub_mock_bot",
      deep_link: "https://t.me/kubehub_mock_bot?start=0123456789abcdef0123456789abcdef",
    }
    createTelegramLinkMock.mockResolvedValue(link)
    const { result } = renderHook(() => useCreateTelegramLink(), { wrapper })

    await act(async () => {
      await result.current.mutateAsync()
    })

    expect(createTelegramLinkMock).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(result.current.data).toEqual(link))
  })

  it("unlinks and invalidates alertconfig and telegram-linked", async () => {
    createTelegramUnlinkMock.mockResolvedValue({ telegram_linked: false })
    const invalidate = vi.fn()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    })
    client.invalidateQueries = invalidate
    const clientWrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useUnlinkTelegram(), { wrapper: clientWrapper })

    await act(async () => {
      await result.current.mutateAsync()
    })

    expect(createTelegramUnlinkMock).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["monitoring", "telegram-linked"] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["monitoring", "alertconfig"] })
  })

  it("unlinks slack and invalidates alertconfig and slack-installed", async () => {
    createSlackUnlinkMock.mockResolvedValue({ slack_installed: false })
    const invalidate = vi.fn()
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
    })
    client.invalidateQueries = invalidate
    const clientWrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useUnlinkSlack(), { wrapper: clientWrapper })

    await act(async () => {
      await result.current.mutateAsync()
    })

    expect(createSlackUnlinkMock).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["monitoring", "slack-installed"] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["monitoring", "alertconfig"] })
  })
})
