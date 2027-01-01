import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createTelegramLink,
  createTelegramUnlink,
  getAlertmanagerConfig,
  getSlackInstalled,
  getTelegramLinked,
  startSlackConnect,
  type TelegramLink,
} from "@/lib/api/monitoring"
import { useAuthStore } from "@/stores/auth-store"
import { TelegramLinkDialog } from "@/components/monitoring/telegram-link-dialog"
import { NotificationSettingsForm } from "@/components/monitoring/notification-settings-form"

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

const createLinkMock = vi.mocked(createTelegramLink)
const createUnlinkMock = vi.mocked(createTelegramUnlink)
const getLinkedMock = vi.mocked(getTelegramLinked)
const getConfigMock = vi.mocked(getAlertmanagerConfig)
const getSlackInstalledMock = vi.mocked(getSlackInstalled)
const startSlackConnectMock = vi.mocked(startSlackConnect)

const CODE = "0123456789abcdef0123456789abcdef"

function linkResponse(overrides: Partial<TelegramLink> = {}): TelegramLink {
  return {
    code: CODE,
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
    ...overrides,
  }
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

function renderDialog(onOpenChange = vi.fn()) {
  render(<TelegramLinkDialog open onOpenChange={onOpenChange} />, { wrapper })
  return onOpenChange
}

beforeEach(() => {
  createLinkMock.mockReset()
  createUnlinkMock.mockReset()
  getLinkedMock.mockReset()
  getConfigMock.mockReset()
  getSlackInstalledMock.mockReset()
  startSlackConnectMock.mockReset()
  navMocks.replace.mockReset()
  navMocks.search = ""
  useAuthStore.setState({ accessToken: "token", isAuthenticated: true, clearTokens: () => {} })
  getLinkedMock.mockResolvedValue(false)
  getSlackInstalledMock.mockResolvedValue(false)
  Object.defineProperty(window.navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("TelegramLinkDialog", () => {
  it("shows the deep link, code and bot fallback when configured", async () => {
    createLinkMock.mockResolvedValue(
      linkResponse({
        bot_username: "kubehub_mock_bot",
        deep_link: `https://t.me/kubehub_mock_bot?start=${CODE}`,
      }),
    )
    renderDialog()

    const openLink = await screen.findByRole("link", { name: /open telegram/i })
    expect(openLink).toHaveAttribute("href", `https://t.me/kubehub_mock_bot?start=${CODE}`)
    expect(openLink).toHaveAttribute("target", "_blank")
    expect(openLink).toHaveAttribute("rel", "noreferrer")
    expect(screen.getByLabelText(/telegram connection code/i)).toHaveValue(CODE)
    expect(document.body.textContent).toContain("@kubehub_mock_bot")
    expect(document.body.textContent).toContain(`/start ${CODE}`)
    expect(screen.getByText(/expires at/i)).toBeInTheDocument()
    expect(screen.getAllByText(/private chat/i).length).toBeGreaterThan(0)
  })

  it("copies the code to the clipboard", async () => {
    createLinkMock.mockResolvedValue(linkResponse({ bot_username: "kubehub_mock_bot" }))
    renderDialog()

    fireEvent.click(await screen.findByRole("button", { name: /copy/i }))
    await waitFor(() =>
      expect(window.navigator.clipboard.writeText).toHaveBeenCalledWith(CODE),
    )
    expect(await screen.findByRole("button", { name: /copied/i })).toBeInTheDocument()
  })

  it("hides the open button and never builds a t.me URL when only the bot username is returned", async () => {
    createLinkMock.mockResolvedValue(linkResponse({ bot_username: "kubehub_mock_bot" }))
    renderDialog()

    expect(await screen.findByLabelText(/telegram connection code/i)).toHaveValue(CODE)
    expect(screen.queryByRole("link", { name: /open telegram/i })).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain("t.me")
    expect(document.body.textContent).toContain("@kubehub_mock_bot")
  })

  it("shows the setup state when neither deep link nor bot username is returned", async () => {
    createLinkMock.mockResolvedValue(linkResponse())
    renderDialog()

    expect(await screen.findByText(/isn.t available yet/i)).toBeInTheDocument()
    expect(screen.getByText(/ask your administrator/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/telegram connection code/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/botfather|bot token|chat id/i)).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument()
  })

  it("shows a generic error without leaking the server message, and retry recovers", async () => {
    createLinkMock
      .mockRejectedValueOnce(new Error("internal error"))
      .mockResolvedValue(linkResponse({ bot_username: "kubehub_mock_bot" }))
    renderDialog()

    expect(await screen.findByText(/couldn.t start telegram connection\. please try again\./i)).toBeInTheDocument()
    expect(screen.getByText(/^Connect Telegram$/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain("internal error")

    fireEvent.click(screen.getByRole("button", { name: /retry/i }))
    expect(await screen.findByLabelText(/telegram connection code/i)).toHaveValue(CODE)
    expect(createLinkMock).toHaveBeenCalledTimes(2)
  })

  it("shows expired state and generates a fresh code", async () => {
    const freshCode = "fedcba9876543210fedcba9876543210"
    createLinkMock
      .mockResolvedValueOnce(
        linkResponse({
          bot_username: "kubehub_mock_bot",
          expires_at: new Date(Date.now() - 1000).toISOString(),
        }),
      )
      .mockResolvedValue(linkResponse({ code: freshCode, bot_username: "kubehub_mock_bot" }))
    renderDialog()

    expect(await screen.findByText(/has expired/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /generate new code/i }))

    expect(await screen.findByLabelText(/telegram connection code/i)).toHaveValue(freshCode)
    expect(createLinkMock).toHaveBeenCalledTimes(2)
  })

  it("succeeds when telegram_linked flips and closes via Done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    createLinkMock.mockResolvedValue(
      linkResponse({
        bot_username: "kubehub_mock_bot",
        deep_link: `https://t.me/kubehub_mock_bot?start=${CODE}`,
      }),
    )
    getLinkedMock.mockResolvedValueOnce(false).mockResolvedValue(true)
    const onOpenChange = renderDialog()

    await screen.findByLabelText(/telegram connection code/i)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500)
    })
    expect(await screen.findByText(/telegram connected\. the bot confirmed/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /done/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe("NotificationSettingsForm telegram unlink", () => {
  it("confirms before unlinking a linked telegram chat", async () => {
    getLinkedMock.mockResolvedValue(true)
    createUnlinkMock.mockResolvedValue({ telegram_linked: false })
    getConfigMock.mockResolvedValue({
      route: { receiver: "teams" },
      receivers: [{ name: "teams", msteams_configs: [{ webhook_url: "https://x.io/hook" }] }],
    })
    render(<NotificationSettingsForm />, { wrapper })

    expect(await screen.findByText("Connected")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /^unlink$/i }))

    const dialog = await screen.findByText("Stop sending alerts to this Telegram chat?")
    expect(dialog).toBeInTheDocument()
    const dialogEl = screen.getByRole("dialog")
    expect(
      within(dialogEl).getByText(/send \/stop to the bot in Telegram anytime to stop alerts immediately/i),
    ).toBeInTheDocument()
    expect(createUnlinkMock).not.toHaveBeenCalled()

    fireEvent.click(within(dialogEl).getByRole("button", { name: /^unlink$/i }))

    await waitFor(() => expect(createUnlinkMock).toHaveBeenCalledTimes(1))
  })

  it("shows generic unlink error copy without leaking the server message", async () => {
    getLinkedMock.mockResolvedValue(true)
    createUnlinkMock.mockRejectedValue(new Error("internal error"))
    getConfigMock.mockResolvedValue({
      route: { receiver: "teams" },
      receivers: [{ name: "teams", msteams_configs: [{ webhook_url: "https://x.io/hook" }] }],
    })
    render(<NotificationSettingsForm />, { wrapper })

    fireEvent.click(await screen.findByRole("button", { name: /^unlink$/i }))
    const dialogEl = screen.getByRole("dialog")
    fireEvent.click(within(dialogEl).getByRole("button", { name: /^unlink$/i }))

    expect(
      await screen.findByText(/couldn.t unlink telegram\. please try again\./i),
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toContain("internal error")
  })
})
