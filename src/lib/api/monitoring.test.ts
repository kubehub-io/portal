import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/api/http", () => ({
  authFetch: vi.fn(),
  readETag: (res: Response) => res.headers?.get("ETag") ?? undefined,
}))

import { authFetch } from "@/lib/api/http"
import {
  alertEntity,
  alertName,
  alertState,
  countBySeverity,
  createTelegramLink,
  createTelegramUnlink,
  formatAlertAge,
  getAlertSeverity,
  getAlertmanagerEnvelope,
  getTelegramLinked,
  highestSeverity,
  isAlertActive,
  listAlerts,
  type Alert,
} from "@/lib/api/monitoring"

const authFetchMock = vi.mocked(authFetch)

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: { get: () => null },
  } as unknown as Response
}

beforeEach(() => {
  authFetchMock.mockReset()
})

function alert(severity?: string, extra: Partial<Alert> = {}): Alert {
  return {
    labels: { alertname: "TestAlert", ...(severity ? { severity } : {}) },
    ...extra,
  }
}

/** The payload shape returned by the real API, captured from a live response. */
const nodeDown: Alert = {
  annotations: {
    description: "Kubelet metrics scrape is down on node ubuntu-alerted",
    summary: "Node ubuntu-alerted is down",
  },
  endsAt: "2026-09-26T18:26:52.638Z",
  fingerprint: "88ff9373df885b48",
  receivers: [{ name: "tgbot-kubehub" }],
  startsAt: "2026-09-25T21:53:50.623Z",
  status: { inhibitedBy: [], mutedBy: [], silencedBy: [], state: "active" },
  updatedAt: "2026-09-26T18:21:52.655Z",
  generatorURL: "/graph?g0.expr=up%20%3D%3D%200",
  labels: { alertname: "NodeDown", cluster: "alerted", node: "ubuntu-alerted", severity: "critical" },
}

describe("getAlertSeverity", () => {
  it("reads the severity label", () => {
    expect(getAlertSeverity(alert("critical"))).toBe("critical")
    expect(getAlertSeverity(alert("warning"))).toBe("warning")
  })

  it("defaults to none when the label is missing or unknown", () => {
    expect(getAlertSeverity(alert(undefined))).toBe("none")
    expect(getAlertSeverity(alert("bogus"))).toBe("none")
  })

  it("maps page/p1 style severities onto critical", () => {
    expect(getAlertSeverity(alert("page"))).toBe("critical")
    expect(getAlertSeverity(alert("P1"))).toBe("critical")
  })
})

describe("highestSeverity", () => {
  it("is none for an empty list", () => {
    expect(highestSeverity([])).toBe("none")
  })

  it("escalates to critical when any alert is critical", () => {
    expect(highestSeverity([alert("info"), alert("critical"), alert("warning")])).toBe("critical")
  })

  it("stays at warning when nothing is critical", () => {
    expect(highestSeverity([alert("info"), alert("warning")])).toBe("warning")
  })
})

describe("countBySeverity", () => {
  it("counts each severity", () => {
    expect(countBySeverity([alert("critical"), alert("critical"), alert("warning"), alert()])).toEqual({
      critical: 2,
      warning: 1,
      info: 0,
      none: 1,
    })
  })
})

describe("alertName", () => {
  it("prefers the alertname label", () => {
    expect(alertName(alert("warning"))).toBe("TestAlert")
  })

  it("falls back to the summary annotation", () => {
    expect(alertName({ annotations: { summary: "Something broke" } })).toBe("Something broke")
  })

  it("never returns an empty name", () => {
    expect(alertName({})).toBe("Unknown alert")
  })
})

describe("alertState", () => {
  it("reads status.state, which is where the real API puts it", () => {
    expect(alertState(nodeDown)).toBe("active")
  })

  it("falls back to the legacy top level state", () => {
    expect(alertState({ state: "suppressed" })).toBe("suppressed")
  })

  it("is empty when neither is set", () => {
    expect(alertState({})).toBe("")
  })
})

describe("isAlertActive", () => {
  it("accepts an active alert with a future endsAt", () => {
    expect(isAlertActive(nodeDown, Date.parse("2026-09-26T18:22:00Z"))).toBe(true)
  })

  it("rejects a suppressed alert", () => {
    expect(isAlertActive({ ...nodeDown, status: { state: "suppressed" } })).toBe(false)
  })

  it("rejects an unprocessed alert", () => {
    expect(isAlertActive({ ...nodeDown, status: { state: "unprocessed" } })).toBe(false)
  })

  it("rejects an alert whose endsAt has passed", () => {
    expect(isAlertActive(nodeDown, Date.parse("2026-09-26T19:00:00Z"))).toBe(false)
  })

  it("accepts an alert with no state at all", () => {
    expect(isAlertActive({ labels: { alertname: "A" } })).toBe(true)
  })
})

describe("formatAlertAge", () => {
  const now = Date.parse("2026-09-26T18:22:00Z")

  it("counts from startsAt", () => {
    // 2026-09-25T21:53:50Z -> just under a day
    expect(formatAlertAge(nodeDown, now)).toBe("20h 28m")
  })

  it("falls back to the legacy activeAt", () => {
    expect(formatAlertAge({ activeAt: "2026-09-26T18:12:00Z" }, now)).toBe("10m")
  })

  it("formats seconds, minutes, hours and days", () => {
    const at = (iso: string) => formatAlertAge({ startsAt: iso }, now)
    expect(at("2026-09-26T18:21:30Z")).toBe("30s")
    expect(at("2026-09-26T18:17:00Z")).toBe("5m")
    expect(at("2026-09-26T15:22:00Z")).toBe("3h 0m")
    expect(at("2026-09-24T18:22:00Z")).toBe("2d 0h")
  })

  it("returns a dash when there is no timestamp", () => {
    expect(formatAlertAge({}, now)).toBe("-")
  })

  it("does not go negative for clock skew", () => {
    expect(formatAlertAge({ startsAt: "2026-09-26T18:30:00Z" }, now)).toBe("just now")
  })
})

describe("alertEntity", () => {
  it("falls back to the node label, which the real payload uses", () => {
    expect(alertEntity(nodeDown)).toBe("ubuntu-alerted")
  })

  it("prefers the most specific label available", () => {
    expect(alertEntity({ labels: { instance: "i", pod: "p", node: "n" } })).toBe("i")
    expect(alertEntity({ labels: { pod: "p", node: "n" } })).toBe("p")
  })

  it("is undefined without labels", () => {
    expect(alertEntity({})).toBeUndefined()
  })
})

describe("telegram linking", () => {
  it("creates a link with a POST and no body", async () => {
    const link = {
      code: "0123456789abcdef0123456789abcdef",
      expires_at: "2026-09-27T18:00:00Z",
      bot_username: "kubehub_mock_bot",
      deep_link: "https://t.me/kubehub_mock_bot?start=0123456789abcdef0123456789abcdef",
    }
    authFetchMock.mockResolvedValue(jsonResponse(link))

    await expect(createTelegramLink()).resolves.toEqual(link)
    expect(authFetchMock).toHaveBeenCalledWith("/apis/monitoring-v202609/integrations/telegram/link", {
      method: "POST",
    })
    const init = authFetchMock.mock.calls[0][1] as RequestInit
    expect(init.body).toBeUndefined()
  })

  it("unlinks with a POST and no body and returns telegram_linked false", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({ telegram_linked: false }))

    await expect(createTelegramUnlink()).resolves.toEqual({ telegram_linked: false })
    expect(authFetchMock).toHaveBeenCalledWith("/apis/monitoring-v202609/integrations/telegram/unlink", {
      method: "POST",
    })
    const init = authFetchMock.mock.calls[0][1] as RequestInit
    expect(init.body).toBeUndefined()
  })

  it("reads telegram_linked from the alerts envelope", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({ alerts: [nodeDown], telegram_linked: true }))
    await expect(getTelegramLinked()).resolves.toBe(true)

    authFetchMock.mockResolvedValue(jsonResponse({ alerts: [], telegram_linked: false }))
    await expect(getTelegramLinked()).resolves.toBe(false)
  })

  it("exposes the envelope and keeps listAlerts returning the alerts", async () => {
    authFetchMock.mockResolvedValue(jsonResponse({ alerts: [nodeDown], telegram_linked: true }))

    const envelope = await getAlertmanagerEnvelope()
    expect(envelope.telegram_linked).toBe(true)
    expect(envelope.alerts).toEqual([nodeDown])

    authFetchMock.mockResolvedValue(jsonResponse({ alerts: [nodeDown], telegram_linked: true }))
    await expect(listAlerts()).resolves.toEqual([nodeDown])
  })

  it("treats a bare alerts array as not linked", async () => {
    authFetchMock.mockResolvedValue(jsonResponse([nodeDown]))
    await expect(getTelegramLinked()).resolves.toBe(false)
    authFetchMock.mockResolvedValue(jsonResponse([nodeDown]))
    await expect(listAlerts()).resolves.toEqual([nodeDown])
  })
})
