import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createSlackUnlink,
  getAlertmanagerConfig,
  getSlackInstalled,
  getTelegramLinked,
  putAlertmanagerConfig,
  startSlackConnect,
  type AlertmanagerConfig,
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
  createSlackUnlink: vi.fn(),
  getTelegramLinked: vi.fn(),
  getAlertmanagerConfig: vi.fn(),
  getSlackInstalled: vi.fn(),
  putAlertmanagerConfig: vi.fn(),
  startSlackConnect: vi.fn(),
}))

const getConfigMock = vi.mocked(getAlertmanagerConfig)
const getLinkedMock = vi.mocked(getTelegramLinked)
const getSlackInstalledMock = vi.mocked(getSlackInstalled)
const putConfigMock = vi.mocked(putAlertmanagerConfig)
const createSlackUnlinkMock = vi.mocked(createSlackUnlink)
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

/** Find a status badge scoped to the Slack section (Telegram uses the same Connected vocabulary). */
async function findSlackStatus(text: string) {
  const heading = await screen.findByRole("heading", { name: "Slack" })
  const section = heading.closest("section")
  expect(section).toBeTruthy()
  return within(section as HTMLElement).findByText(text)
}

beforeEach(() => {
  getConfigMock.mockReset()
  getLinkedMock.mockReset()
  getSlackInstalledMock.mockReset()
  createSlackUnlinkMock.mockReset()
  createSlackUnlinkMock.mockResolvedValue({ slack_installed: false })
  putConfigMock.mockReset()
  putConfigMock.mockResolvedValue(undefined)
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

    expect(await findSlackStatus("Not connected")).toBeInTheDocument()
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

    expect(await findSlackStatus("Not connected")).toBeInTheDocument()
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

    expect(await findSlackStatus("Not connected")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /connect slack/i }))

    expect(await screen.findByText(/allow pop-ups/i)).toBeInTheDocument()
  })
})

describe("unified Connected wording", () => {
  it("uses Not connected for both Telegram and Slack when neither is connected", async () => {
    renderForm()

    expect(await screen.findByDisplayValue("teams")).toBeInTheDocument()
    expect(screen.getAllByText("Not connected")).toHaveLength(2)
    expect(screen.queryByText("Linked")).not.toBeInTheDocument()
    expect(screen.queryByText("Not linked")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /connect telegram/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /connect slack/i })).toBeInTheDocument()
  })

  it("uses Connected for both Telegram and Slack when both are connected", async () => {
    getLinkedMock.mockResolvedValue(true)
    getSlackInstalledMock.mockResolvedValue(true)
    renderForm()

    expect(await screen.findByDisplayValue("teams")).toBeInTheDocument()
    expect(screen.getAllByText("Connected")).toHaveLength(2)
    expect(screen.queryByText("Linked")).not.toBeInTheDocument()
    expect(screen.queryByText("Not linked")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^unlink$/i })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /unlink slack/i })).toBeInTheDocument()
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

    expect(await findSlackStatus("Not connected")).toBeInTheDocument()
    expect(navMocks.replace).not.toHaveBeenCalled()
  })
})

describe("kubehub-slack-bot receiver", () => {
  it("auto-adds kubehub-slack-bot exactly once when Slack is installed", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    renderForm()

    expect(await screen.findByDisplayValue("kubehub-slack-bot")).toBeInTheDocument()
    expect(screen.getAllByDisplayValue("kubehub-slack-bot")).toHaveLength(1)
    // The channel is the user-supplied destination; no token field exists.
    expect(screen.getByPlaceholderText("#alerts")).toBeInTheDocument()
    expect(document.body.textContent).not.toContain("bot_token")
    expect(document.body.textContent).not.toContain("app_token")
  })

  it("does not auto-add kubehub-slack-bot when Slack is not installed", async () => {
    renderForm()

    expect(await screen.findByDisplayValue("teams")).toBeInTheDocument()
    expect(screen.queryByDisplayValue("kubehub-slack-bot")).not.toBeInTheDocument()
    expect(screen.queryByPlaceholderText("#alerts")).not.toBeInTheDocument()
  })

  it("does not duplicate an existing kubehub-slack-bot receiver", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    getConfigMock.mockResolvedValue({
      route: { receiver: "kubehub-slack-bot" },
      receivers: [{ name: "kubehub-slack-bot", slack_configs: [{ channel: "#alerts" }] }],
    })
    renderForm()

    expect(await screen.findByDisplayValue("kubehub-slack-bot")).toBeInTheDocument()
    expect(screen.getAllByDisplayValue("kubehub-slack-bot")).toHaveLength(1)
    expect(screen.getByDisplayValue("#alerts")).toBeInTheDocument()
    // Nothing was added, so the draft is not dirty.
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDisabled()
  })

  it("does not re-add kubehub-slack-bot after it is removed in the same session", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    renderForm()

    await screen.findByDisplayValue("kubehub-slack-bot")
    fireEvent.click(screen.getAllByTitle("Remove receiver")[1])

    await waitFor(() =>
      expect(screen.queryByDisplayValue("kubehub-slack-bot")).not.toBeInTheDocument(),
    )
    expect(screen.getByDisplayValue("teams")).toBeInTheDocument()
  })

  it("saves the sole kubehub-slack-bot receiver with the root route pointed at it once a channel is set", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    getConfigMock.mockResolvedValue({ route: {}, receivers: [] })
    renderForm()

    await screen.findByDisplayValue("kubehub-slack-bot")
    fireEvent.change(screen.getByPlaceholderText("#alerts"), { target: { value: "#ops-alerts" } })
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))

    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    expect(putConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        route: expect.objectContaining({ receiver: "kubehub-slack-bot" }),
        receivers: [{ name: "kubehub-slack-bot", slack_configs: [{ channel: "#ops-alerts" }] }],
      }),
    )
  })
})

describe("kubehub-slack-bot telegram cleanup", () => {
  const telegramBotReceiver = {
    name: "kubehub-telegram-bot",
    telegram_configs: [{ chat_id: 123 }],
  }

  it("seeds a Slack-only kubehub-slack-bot alongside an existing kubehub-telegram-bot", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    getConfigMock.mockResolvedValue({
      route: { receiver: "kubehub-telegram-bot" },
      receivers: [telegramBotReceiver],
    })
    renderForm()

    expect(await screen.findByDisplayValue("kubehub-slack-bot")).toBeInTheDocument()
    // No merged "Telegram, Slack" badge, and the Telegram layout renders
    // only on the telegram bot card, not on the seeded Slack receiver.
    expect(screen.queryByText("Telegram, Slack")).not.toBeInTheDocument()
    expect(screen.getAllByText(/connected private Telegram chat/i)).toHaveLength(1)
    expect(screen.getByPlaceholderText("#alerts")).toBeInTheDocument()
  })

  it("cleans a saved kubehub-slack-bot with telegram_configs on load, starts dirty, and saves no telegram for it", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    getConfigMock.mockResolvedValue({
      route: { receiver: "kubehub-slack-bot" },
      receivers: [
        telegramBotReceiver,
        {
          name: "kubehub-slack-bot",
          telegram_configs: [{ chat_id: 123 }],
          slack_configs: [{ channel: "#general" }],
        },
      ],
    })
    renderForm()

    expect(await screen.findByDisplayValue("#general")).toBeInTheDocument()
    expect(screen.queryByText("Telegram, Slack")).not.toBeInTheDocument()
    expect(screen.getAllByText(/connected private Telegram chat/i)).toHaveLength(1)
    // Cleaning saved state is a pending change, so Save persists it.
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^save$/i })).not.toBeDisabled()

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))

    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    const savedConfig = putConfigMock.mock.calls[0][0] as AlertmanagerConfig
    const savedSlackBot = savedConfig.receivers?.find((r) => r.name === "kubehub-slack-bot")
    expect(savedSlackBot).toEqual({
      name: "kubehub-slack-bot",
      slack_configs: [{ channel: "#general" }],
    })
    expect(savedSlackBot?.telegram_configs).toBeUndefined()
    // kubehub-telegram-bot is untouched by the cleanup.
    expect(
      savedConfig.receivers?.find((r) => r.name === "kubehub-telegram-bot")?.telegram_configs,
    ).toEqual([{ chat_id: 123 }])
    expect(savedConfig.route.receiver).toBe("kubehub-slack-bot")
  })
})

describe("owner config fixture: root slack bot, telegram bot unrouted", () => {
  // Exact served shape from the owner live test: route root is the
  // Slack bot, kubehub-telegram-bot is referenced by no route, and the
  // Slack bot carries a duplicate telegram_configs entry.
  const ownerConfig: AlertmanagerConfig = {
    route: {
      receiver: "kubehub-slack-bot",
      group_by: ["alertname"],
      group_wait: "30s",
      group_interval: "5m",
      repeat_interval: "4h",
    },
    receivers: [
      { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 8473039337 }] },
      {
        name: "kubehub-slack-bot",
        slack_configs: [{ channel: "#general", send_resolved: true }],
        telegram_configs: [{ chat_id: 8473039337 }],
      },
    ],
  }

  beforeEach(() => {
    getSlackInstalledMock.mockResolvedValue(true)
    getLinkedMock.mockResolvedValue(true)
    getConfigMock.mockResolvedValue(ownerConfig)
  })

  it("loads Slack-only for kubehub-slack-bot, warns kubehub-telegram-bot is unrouted, and saves no slack-bot telegram", async () => {
    renderForm()

    expect(await screen.findByDisplayValue("#general")).toBeInTheDocument()
    expect(screen.queryByText("Telegram, Slack")).not.toBeInTheDocument()
    expect(screen.getAllByText(/connected private Telegram chat/i)).toHaveLength(1)
    expect(screen.getByRole("heading", { name: "Route" })).toBeInTheDocument()
    expect(screen.getByText(/kubehub-telegram-bot will not receive alerts/i)).toBeInTheDocument()
    expect(screen.getByText(/no route points to it/i)).toBeInTheDocument()
    expect(screen.getAllByText(/root receiver \(kubehub-slack-bot\)/i).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))

    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    const savedConfig = putConfigMock.mock.calls[0][0] as AlertmanagerConfig
    const savedSlackBot = savedConfig.receivers?.find((r) => r.name === "kubehub-slack-bot")
    expect(savedSlackBot).toEqual({
      name: "kubehub-slack-bot",
      slack_configs: [{ channel: "#general", send_resolved: true }],
    })
    expect(savedSlackBot?.telegram_configs).toBeUndefined()
    expect(
      savedConfig.receivers?.find((r) => r.name === "kubehub-telegram-bot")?.telegram_configs,
    ).toEqual([{ chat_id: 8473039337 }])
    expect(savedConfig.route).toEqual(
      expect.objectContaining({
        receiver: "kubehub-slack-bot",
        group_by: ["alertname"],
        group_wait: "30s",
        group_interval: "5m",
        repeat_interval: "4h",
      }),
    )
  })

  it("shows no unreachable warning when a child route points at kubehub-telegram-bot", async () => {
    getConfigMock.mockResolvedValue({
      ...ownerConfig,
      route: { ...ownerConfig.route, routes: [{ receiver: "kubehub-telegram-bot" }] },
    })
    renderForm()

    expect(await screen.findByDisplayValue("#general")).toBeInTheDocument()
    expect(screen.queryByText(/will not receive alerts/i)).not.toBeInTheDocument()
  })

  it("shows no unreachable warning in single-receiver mode", async () => {
    getConfigMock.mockResolvedValue({
      route: { receiver: "kubehub-slack-bot" },
      receivers: [
        {
          name: "kubehub-slack-bot",
          slack_configs: [{ channel: "#general", send_resolved: true }],
          telegram_configs: [{ chat_id: 8473039337 }],
        },
      ],
    })
    renderForm()

    expect(await screen.findByDisplayValue("#general")).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Route" })).not.toBeInTheDocument()
    expect(screen.queryByText(/will not receive alerts/i)).not.toBeInTheDocument()
  })
})

describe("child policies editor", () => {
  const ownerLikeConfig: AlertmanagerConfig = {
    route: {
      receiver: "kubehub-slack-bot",
      group_by: ["alertname"],
      group_wait: "30s",
      group_interval: "5m",
      repeat_interval: "4h",
    },
    receivers: [
      { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 8473039337 }] },
      {
        name: "kubehub-slack-bot",
        slack_configs: [{ channel: "#general", send_resolved: true }],
        telegram_configs: [{ chat_id: 8473039337 }],
      },
    ],
  }

  beforeEach(() => {
    getSlackInstalledMock.mockResolvedValue(true)
    getLinkedMock.mockResolvedValue(true)
    getConfigMock.mockResolvedValue(ownerLikeConfig)
    // jsdom gaps Radix Select touches when opening in tests.
    const proto = window.HTMLElement.prototype as unknown as Record<string, unknown>
    if (!proto.hasPointerCapture) proto.hasPointerCapture = () => false
    if (!proto.releasePointerCapture) proto.releasePointerCapture = () => {}
    if (!proto.scrollIntoView) proto.scrollIntoView = () => {}
  })

  function policyCard(index: number) {
    const label = screen.getByText(new RegExp(`^Policy ${index + 1}$`))
    const card = label.closest("div.rounded-md")
    expect(card).toBeTruthy()
    return within(card as HTMLElement)
  }

  async function choosePolicyReceiver(index: number, receiverName: string) {
    const card = policyCard(index)
    const trigger = card.getByRole("combobox")
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    const option = await screen.findByRole("option", { name: receiverName })
    fireEvent.click(option)
  }

  it("owner fixture gains a telegram-bot child policy and the unreachable warning clears", async () => {
    renderForm()

    expect(await screen.findByDisplayValue("#general")).toBeInTheDocument()
    expect(screen.getByText(/kubehub-telegram-bot will not receive alerts/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /add policy/i }))
    expect(await screen.findByText(/^Policy 1$/)).toBeInTheDocument()

    await choosePolicyReceiver(0, "kubehub-telegram-bot")

    await waitFor(() =>
      expect(screen.queryByText(/will not receive alerts/i)).not.toBeInTheDocument(),
    )

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))
    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    const savedConfig = putConfigMock.mock.calls[0][0] as AlertmanagerConfig
    expect(savedConfig.route.routes).toEqual([{ receiver: "kubehub-telegram-bot" }])
    expect(
      savedConfig.receivers?.find((r) => r.name === "kubehub-slack-bot"),
    ).toEqual({
      name: "kubehub-slack-bot",
      slack_configs: [{ channel: "#general", send_resolved: true }],
    })
  })

  it("builds the both-all fanout shape from the UI: sibling match-all policies, continue on all but the last", async () => {
    renderForm()

    expect(await screen.findByDisplayValue("#general")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /add policy/i }))
    await screen.findByText(/^Policy 1$/)
    await choosePolicyReceiver(0, "kubehub-telegram-bot")
    // First matching policy (telegram, match-all) continues to siblings.
    fireEvent.click(policyCard(0).getByRole("checkbox"))

    fireEvent.click(screen.getByRole("button", { name: /add policy/i }))
    await screen.findByText(/^Policy 2$/)
    // Second policy defaults to the root receiver (kubehub-slack-bot), match-all.

    expect(screen.queryByText(/will not receive alerts/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))
    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    const savedConfig = putConfigMock.mock.calls[0][0] as AlertmanagerConfig
    expect(savedConfig.route.routes).toEqual([
      { receiver: "kubehub-telegram-bot", continue: true },
      { receiver: "kubehub-slack-bot" },
    ])
  })

  it("edits matchers row by row, rejects invalid matcher text, and saves valid subset routing", async () => {
    renderForm()

    await screen.findByDisplayValue("#general")
    fireEvent.click(screen.getByRole("button", { name: /add policy/i }))
    await screen.findByText(/^Policy 1$/)

    fireEvent.click(policyCard(0).getByRole("button", { name: /add matcher/i }))
    const matcherInput = policyCard(0).getByPlaceholderText('severity="critical"')
    fireEvent.change(matcherInput, { target: { value: "not a matcher" } })
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))

    expect(
      await screen.findByText(/use a matcher such as severity="critical"/i),
    ).toBeInTheDocument()
    expect(putConfigMock).not.toHaveBeenCalled()

    fireEvent.change(matcherInput, { target: { value: 'severity="critical"' } })
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))

    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    const savedConfig = putConfigMock.mock.calls[0][0] as AlertmanagerConfig
    expect(savedConfig.route.routes).toEqual([
      { receiver: "kubehub-slack-bot", matchers: ['severity="critical"'] },
    ])
  })

  it("renders existing served child policies and round-trips preserved fields on save", async () => {
    getConfigMock.mockResolvedValue({
      route: {
        receiver: "kubehub-slack-bot",
        routes: [
          {
            receiver: "kubehub-telegram-bot",
            matchers: ['severity="critical"'],
            continue: true,
            group_wait: "10s",
            match: { team: "ops" },
            routes: [{ receiver: "kubehub-slack-bot", matchers: ['team="x"'] }],
          },
        ],
      },
      receivers: [
        { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 8473039337 }] },
        { name: "kubehub-slack-bot", slack_configs: [{ channel: "#general", send_resolved: true }] },
      ],
    })
    renderForm()

    expect(await screen.findByDisplayValue('severity="critical"')).toBeInTheDocument()
    expect(policyCard(0).getByRole("checkbox")).toBeChecked()
    expect(screen.getByText(/preserved from the served config/i)).toBeInTheDocument()
    expect(screen.queryByText(/will not receive alerts/i)).not.toBeInTheDocument()

    // A no-op matcher add/remove marks the draft dirty without changing data.
    fireEvent.click(policyCard(0).getByRole("button", { name: /add matcher/i }))
    const removeButtons = policyCard(0).getAllByTitle("Remove matcher")
    fireEvent.click(removeButtons[removeButtons.length - 1])

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))
    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    const savedConfig = putConfigMock.mock.calls[0][0] as AlertmanagerConfig
    expect(savedConfig.route.routes).toEqual([
      {
        receiver: "kubehub-telegram-bot",
        matchers: ['severity="critical"'],
        continue: true,
        group_wait: "10s",
        match: { team: "ops" },
        routes: [{ receiver: "kubehub-slack-bot", matchers: ['team="x"'] }],
      },
    ])
  })
})

describe("Slack unlink", () => {
  it("shows no unlink button when Slack is not connected", async () => {
    renderForm()

    expect(await screen.findByDisplayValue("teams")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /unlink slack/i })).not.toBeInTheDocument()
  })

  it("confirms before unlinking, then flips to Not connected and removes kubehub-slack-bot from the draft", async () => {
    let installed = true
    getSlackInstalledMock.mockImplementation(async () => installed)
    createSlackUnlinkMock.mockImplementation(async () => {
      installed = false
      return { slack_installed: false }
    })
    renderForm()

    await screen.findByDisplayValue("kubehub-slack-bot")
    fireEvent.change(screen.getByPlaceholderText("#alerts"), { target: { value: "#ops" } })

    fireEvent.click(screen.getByRole("button", { name: /unlink slack/i }))
    const dialogEl = await screen.findByRole("dialog")
    expect(within(dialogEl).getByText(/disconnect slack/i)).toBeInTheDocument()
    expect(within(dialogEl).getByText(/alerts will stop going to slack/i)).toBeInTheDocument()
    expect(within(dialogEl).getByText(/connect slack again at any time/i)).toBeInTheDocument()
    expect(createSlackUnlinkMock).not.toHaveBeenCalled()

    fireEvent.click(within(dialogEl).getByRole("button", { name: /^unlink$/i }))

    await waitFor(() => expect(createSlackUnlinkMock).toHaveBeenCalledTimes(1))
    expect(await findSlackStatus("Not connected")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /connect slack/i })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByDisplayValue("kubehub-slack-bot")).not.toBeInTheDocument(),
    )
    expect(screen.getByDisplayValue("teams")).toBeInTheDocument()
  })

  it("strips a saved kubehub-slack-bot after the alertconfig refetch and starts dirty so the removal can be saved", async () => {
    let installed = true
    getSlackInstalledMock.mockImplementation(async () => installed)
    createSlackUnlinkMock.mockImplementation(async () => {
      installed = false
      return { slack_installed: false }
    })
    // The backend leaves saved slack_configs untouched on unlink, so the
    // refetched config still contains the saved kubehub-slack-bot.
    getConfigMock.mockResolvedValue({
      route: { receiver: "kubehub-slack-bot" },
      receivers: [
        { name: "kubehub-slack-bot", slack_configs: [{ channel: "#ops" }] },
        { name: "teams", msteams_configs: [{ webhook_url: "https://x.io/hook" }] },
      ],
    })
    renderForm()

    await screen.findByDisplayValue("kubehub-slack-bot")
    fireEvent.click(screen.getByRole("button", { name: /unlink slack/i }))
    const dialogEl = await screen.findByRole("dialog")
    fireEvent.click(within(dialogEl).getByRole("button", { name: /^unlink$/i }))

    await findSlackStatus("Not connected")
    await waitFor(() =>
      expect(screen.queryByDisplayValue("kubehub-slack-bot")).not.toBeInTheDocument(),
    )
    expect(screen.getByDisplayValue("teams")).toBeInTheDocument()
    // Removal of saved state is a pending change: Save is enabled.
    expect(screen.getByRole("button", { name: /^save$/i })).not.toBeDisabled()
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument()
  })

  it("shows generic unlink error copy without leaking the server message and keeps state", async () => {
    getSlackInstalledMock.mockResolvedValue(true)
    createSlackUnlinkMock.mockRejectedValue(new Error("internal secret detail"))
    renderForm()

    await screen.findByDisplayValue("kubehub-slack-bot")
    fireEvent.click(screen.getByRole("button", { name: /unlink slack/i }))
    const dialogEl = await screen.findByRole("dialog")
    fireEvent.click(within(dialogEl).getByRole("button", { name: /^unlink$/i }))

    expect(await screen.findByText(/couldn't unlink slack\. please try again\./i)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain("internal secret detail")
    expect(screen.getByText("Connected")).toBeInTheDocument()
    expect(screen.getByDisplayValue("kubehub-slack-bot")).toBeInTheDocument()
    expect(createSlackUnlinkMock).toHaveBeenCalledTimes(1)
  })
})

describe("routing UI visibility", () => {
  const twoReceivers: AlertmanagerConfig = {
    route: { receiver: "teams" },
    receivers: [
      { name: "teams", msteams_configs: [{ webhook_url: "https://x.io/hook" }] },
      { name: "mail", email_configs: [{ to: "oncall@example.com" }] },
    ],
  }

  it("hides the routing UI with exactly one receiver but keeps receiver editing and add/remove controls", async () => {
    renderForm()

    expect(await screen.findByDisplayValue("teams")).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Route" })).not.toBeInTheDocument()
    expect(screen.queryByText("Group by")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /add receiver/i })).toBeInTheDocument()
    expect(screen.getByTitle("Remove receiver")).toBeInTheDocument()
  })

  it("shows the routing UI with multiple receivers", async () => {
    getConfigMock.mockResolvedValue(twoReceivers)
    renderForm()

    expect(await screen.findByDisplayValue("mail")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Route" })).toBeInTheDocument()
    expect(screen.getByText("Group by")).toBeInTheDocument()
  })

  it("reveals the routing UI when a second receiver is added to a single-receiver config", async () => {
    renderForm()

    await screen.findByDisplayValue("teams")
    expect(screen.queryByRole("heading", { name: "Route" })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /add receiver/i }))

    expect(await screen.findByRole("heading", { name: "Route" })).toBeInTheDocument()
    expect(screen.getByDisplayValue("receiver-2")).toBeInTheDocument()
  })

  it("hides the routing UI when removing receivers down to one", async () => {
    getConfigMock.mockResolvedValue(twoReceivers)
    renderForm()

    await screen.findByDisplayValue("mail")
    expect(screen.getByRole("heading", { name: "Route" })).toBeInTheDocument()

    fireEvent.click(screen.getAllByTitle("Remove receiver")[0])

    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Route" })).not.toBeInTheDocument(),
    )
    expect(screen.getByDisplayValue("mail")).toBeInTheDocument()
    expect(screen.queryByDisplayValue("teams")).not.toBeInTheDocument()
  })

  it("points the root route at a renamed sole receiver on save", async () => {
    renderForm()

    const input = await screen.findByDisplayValue("teams")
    fireEvent.change(input, { target: { value: "oncall" } })
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }))

    await waitFor(() => expect(putConfigMock).toHaveBeenCalled())
    expect(putConfigMock).toHaveBeenCalledWith(
      expect.objectContaining({
        route: expect.objectContaining({ receiver: "oncall" }),
        receivers: [
          expect.objectContaining({ name: "oncall" }),
        ],
      }),
    )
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
