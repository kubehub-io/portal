import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { useAlertmanagerConfig } from "@/hooks/use-monitoring"
import AlertConfigListPage from "./page"

vi.mock("@/hooks/use-monitoring", () => ({
  useAlertmanagerConfig: vi.fn(),
}))

const useAlertmanagerConfigMock = vi.mocked(useAlertmanagerConfig)

beforeEach(() => {
  useAlertmanagerConfigMock.mockReset()
})

describe("AlertConfigListPage types", () => {
  it("does not surface a phantom Telegram type from a served kubehub-slack-bot carrying telegram_configs", () => {
    useAlertmanagerConfigMock.mockReturnValue({
      data: {
        route: { receiver: "kubehub-slack-bot" },
        receivers: [
          {
            name: "kubehub-slack-bot",
            slack_configs: [{ channel: "#general" }],
            telegram_configs: [{ chat_id: 8473039337 }],
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as unknown as ReturnType<typeof useAlertmanagerConfig>)
    render(<AlertConfigListPage />)

    expect(screen.getByText("kubehub-slack-bot")).toBeInTheDocument()
    expect(screen.getByText("Slack")).toBeInTheDocument()
    expect(screen.queryByText("Telegram")).not.toBeInTheDocument()
  })

  it("still lists Telegram when kubehub-telegram-bot legitimately carries it", () => {
    useAlertmanagerConfigMock.mockReturnValue({
      data: {
        route: { receiver: "kubehub-slack-bot" },
        receivers: [
          { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 8473039337 }] },
          {
            name: "kubehub-slack-bot",
            slack_configs: [{ channel: "#general" }],
            telegram_configs: [{ chat_id: 8473039337 }],
          },
        ],
      },
      isLoading: false,
      isError: false,
      error: null,
    } as unknown as ReturnType<typeof useAlertmanagerConfig>)
    render(<AlertConfigListPage />)

    expect(screen.getByText("Telegram")).toBeInTheDocument()
    expect(screen.getByText("Slack")).toBeInTheDocument()
  })
})
