import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  getAlertmanagerConfig,
  getSlackInstalled,
  getTelegramLinked,
  startSlackConnect,
} from "@/lib/api/monitoring"
import { useAuthStore } from "@/stores/auth-store"
import {
  NotificationSettingsForm,
  slackConnectErrorMessage,
} from "@/components/monitoring/notification-settings-form"

const navMocks = vi.hoisted(() => ({
  replace: vi.fn(),
  search: "",
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: navMocks.replace }),
  usePathname: () => "/alertconfig/default",
  useSearchParams: () => new URLSearchParams(navMocks.search),
}))

vi.mock("@/lib/api/monitoring", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/monitoring")>()),
  createTelegramLink: vi.fn(),
  createTelegramUnlink: vi.fn(),
  getTelegramLinked: vi.fn(),
  getAlertmanagerConfig: vi.fn(),
  getSlackInstalled: vi.fn(),
  startSlackConnect: vi.fn(),
}))

const getConfigMock = vi.mocked(getAlertmanagerConfig)
const getLinkedMock = vi.mocked(getTelegramLinked)
const getSlackInstalledMock = vi.mocked(getSlackInstalled)
const startSlackConnectMock = vi.mocked(startSlackConnect)

const SLACK_URL = "https://slack.com/oauth/v2/authorize?state=nonce-1"

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

function renderForm() {
  return render(<NotificationSettingsForm />, { wrapper })
}

beforeEach(() => {
  getConfigMock.mockReset()
  getLinkedMock.mockReset()
  getSlackInstalledMock.mockReset()
  startSlackConnectMock.mockReset()
  navMocks.replace.mockReset()
  navMocks.search = ""
  useAuthStore.setState({ accessToken: "token", isAuthenticated: true, clearTokens: () => {} })
  getLinkedMock.mockResolvedValue(false)
  getSlackInstalledMock.mockResolvedValue(false)
  getConfigMock.mockResolvedValue({
    route: { receiver: "teams" },
    receivers: [{ name: "teams", msteams_configs: [{ webhook_url: "https://x.io/hook" }] }],
  })
  startSlackConnectMock.mockResolvedValue({
    url: SLACK_URL,
    expires_at: new Date(Date.now() + 600_000).toISOString(),
  })
  vi.spyOn(window, "open").mockImplementation(() => ({}) as Window)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("Slack connect button", () => {
  it("shows Connect Slack when not installed and opens the returned URL in a new tab", async () => {
    renderForm()

    expect(await screen.findByText("Not connected")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /connect slack/i }))

    await waitFor(() =>
      expect(startSlackConnectMock).toHaveBeenCalledWith(
        `${window.location.origin}/alertconfig/default`,
      ),
    )
    expect(window.open).toHaveBeenCalledWith(SLACK_URL, "_blank", "noopener,noreferrer")
  })

  it("shows the connected state and no connect button when installed", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    renderForm()

    expect(await screen.findByText("Connected")).toBeInTheDocument()
    expect(document.body.textContent).toContain("Slack is connected")
    expect(screen.queryByRole("button", { name: /connect slack/i })).not.toBeInTheDocument()
  })

  it("shows a generic error without leaking the server message when start fails", async () => {
    startSlackConnectMock.mockRejectedValue(new Error("internal secret detail"))
    renderForm()

    expect(await screen.findByText("Not connected")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /connect slack/i }))

    expect(
      await screen.findByText(/couldn't start slack connection\. please try again\./i),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toContain("internal secret detail")
    expect(window.open).not.toHaveBeenCalled()
  })

  it("asks the user to allow pop-ups when the authorization window is blocked", async () => {
    vi.mocked(window.open).mockImplementation(() => null)
    renderForm()

    expect(await screen.findByText("Not connected")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /connect slack/i }))

    expect(await screen.findByText(/allow pop-ups/i)).toBeInTheDocument()
  })
})

describe("Slack landing banner", () => {
  it("shows a success banner, strips the flag and refetches the alertconfig on ?slack=connected", async () => {
    navMocks.search = "slack=connected"
    renderForm()

    expect(await screen.findByText(/slack connected\. alerts can now be sent/i)).toBeInTheDocument()
    expect(navMocks.replace).toHaveBeenCalledWith("/alertconfig/default", { scroll: false })
    await waitFor(() => expect(getConfigMock.mock.calls.length).toBeGreaterThan(1))
    // The banner survives the refetch-driven remount of the editor.
    expect(screen.getByText(/slack connected/i)).toBeInTheDocument()
  })

  it.each([
    ["denied", /consent was declined/i],
    ["missing_code", /did not return an authorization code/i],
    ["exchange_failed", /authorization exchange failed/i],
    ["store_failed", /could not be saved/i],
  ])("shows a friendly banner for ?slack=error=%s and strips the flag", async (code, pattern) => {
    navMocks.search = `slack=error=${code}`
    renderForm()

    expect(await screen.findByText(pattern)).toBeInTheDocument()
    expect(navMocks.replace).toHaveBeenCalledWith("/alertconfig/default", { scroll: false })
  })

  it("dismisses the banner on request", async () => {
    navMocks.search = "slack=connected"
    renderForm()

    await screen.findByText(/slack connected/i)
    fireEvent.click(screen.getByRole("button", { name: /dismiss slack message/i }))
    await waitFor(() =>
      expect(screen.queryByText(/slack connected\. alerts/i)).not.toBeInTheDocument(),
    )
  })

  it("shows no banner and does not touch the URL without a slack flag", async () => {
    renderForm()

    expect(await screen.findByText("Not connected")).toBeInTheDocument()
    expect(navMocks.replace).not.toHaveBeenCalled()
  })
})

describe("slackConnectErrorMessage", () => {
  it("maps every callback error code and falls back for unknown codes", () => {
    expect(slackConnectErrorMessage("denied")).toMatch(/declined/i)
    expect(slackConnectErrorMessage("missing_code")).toMatch(/authorization code/i)
    expect(slackConnectErrorMessage("exchange_failed")).toMatch(/exchange failed/i)
    expect(slackConnectErrorMessage("store_failed")).toMatch(/could not be saved/i)
    expect(slackConnectErrorMessage("something-else")).toMatch(/slack connection failed/i)
    expect(slackConnectErrorMessage("")).toMatch(/slack connection failed/i)
  })
})
