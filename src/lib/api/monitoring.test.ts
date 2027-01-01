import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/api/http", () => ({
  authFetchAt: vi.fn(),
}))

vi.mock("@/lib/config", () => ({
  getConfig: vi.fn(async () => ({
    monitoringConfig: { apiUrl: "https://alertmanager.example.test/" },
  })),
}))

import { authFetchAt } from "@/lib/api/http"
import {
  alertEntity,
  alertName,
  alertState,
  countBySeverity,
  createTelegramLink,
  createTelegramUnlink,
  formatAlertAge,
  getAlertSeverity,
  getAlertmanagerConfig,
  getRules,
  getTelegramLinked,
  highestSeverity,
  isAlertActive,
  createSilence,
  listAlerts,
  listRuleNamespaces,
  putAlertmanagerConfig,
  putRules,
  silenceForAlert,
  startSlackConnect,
  getSlackInstalled,
  createSlackUnlink,
  type Alert,
} from "@/lib/api/monitoring"

const authFetchAtMock = vi.mocked(authFetchAt)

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
  authFetchAtMock.mockReset()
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

describe("monitoring API client", () => {
  it("lists alerts from the Alertmanager v2 path on the configured base", async () => {
    authFetchAtMock.mockResolvedValue(jsonResponse([nodeDown]))

    await listAlerts({ filter: ["severity=critical"], receiverMatchers: ["team=a"] })

    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/alertmanager/api/v2/alerts?filter=severity%3Dcritical&receiver_matchers%5B%5D=team%3Da",
      expect.objectContaining({ cache: "no-store" }),
    )
  })

  it("maps the ruler namespace map and marks the system namespace read-only", async () => {
    authFetchAtMock.mockResolvedValue(
      jsonResponse({
        kubehub: [{ name: "system", rules: [] }],
        platform: [{ name: "g1", rules: [{ alert: "A", expr: "up == 0" }] }],
      }),
    )

    await expect(listRuleNamespaces()).resolves.toEqual([
      { namespace: "kubehub", groups: [{ name: "system", rules: [] }], readOnly: true },
      { namespace: "platform", groups: [{ name: "g1", rules: [{ alert: "A", expr: "up == 0" }] }] },
    ])
    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/prometheus/config/v1/rules",
      {},
    )
  })

  it("lists the kubehub-only payload as a read-only namespace with its alerts visible", async () => {
    authFetchAtMock.mockResolvedValue(
      jsonResponse({
        kubehub: [
          {
            name: "PersistentVolume-alerts",
            interval: "1m",
            rules: [{ alert: "PVCUsageHigh", expr: "kubelet_volume_stats_used_bytes > 0" }],
          },
          {
            name: "node-alerts",
            interval: "1m",
            rules: [{ alert: "NodeDown", expr: "up == 0" }],
          },
        ],
      }),
    )

    const result = await listRuleNamespaces()

    expect(result).toHaveLength(1)
    expect(result[0].namespace).toBe("kubehub")
    expect(result[0].readOnly).toBe(true)
    expect(result[0].groups).toHaveLength(2)
    const alerts = result[0].groups.flatMap((group) => (group.rules ?? []).map((rule) => rule.alert))
    expect(alerts).toEqual(["PVCUsageHigh", "NodeDown"])
    const ruleCount = result[0].groups.reduce((total, group) => total + (group.rules?.length ?? 0), 0)
    expect(ruleCount).toBe(2)
  })

  it("unwraps the single-key rules map", async () => {
    authFetchAtMock.mockResolvedValue(
      jsonResponse({ platform: [{ name: "g1", rules: [{ record: "r", expr: "up" }] }] }),
    )

    await expect(getRules("platform")).resolves.toEqual({
      name: "platform",
      groups: [{ name: "g1", rules: [{ record: "r", expr: "up" }] }],
    })
  })

  it("posts a bare groups array to replace a namespace's rules", async () => {
    authFetchAtMock.mockResolvedValue(jsonResponse(null))

    await putRules("platform", { name: "platform", groups: [{ name: "g1", rules: [] }] })

    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/prometheus/config/v1/rules/platform",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify([{ name: "g1", rules: [] }]),
      }),
    )
  })

  it("reads and replaces the alertmanager config envelope, preserving template files", async () => {
    const config = { route: { receiver: "default" }, receivers: [{ name: "default" }] }
    authFetchAtMock.mockResolvedValue(
      jsonResponse({
        template_files: { "a.tmpl": "hello" },
        alertmanager_config: config,
        telegram_linked: true,
        slack_installed: false,
      }),
    )

    await expect(getAlertmanagerConfig()).resolves.toEqual(config)

    authFetchAtMock.mockClear()
    authFetchAtMock.mockResolvedValueOnce(
      jsonResponse({ template_files: { "a.tmpl": "hello" }, alertmanager_config: config }),
    )
    authFetchAtMock.mockResolvedValueOnce(jsonResponse({}))

    await putAlertmanagerConfig({ route: { receiver: "other" }, receivers: [] })

    expect(authFetchAtMock).toHaveBeenLastCalledWith(
      "https://alertmanager.example.test",
      "/alertmanager/api/v1/alerts",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          template_files: { "a.tmpl": "hello" },
          alertmanager_config: { route: { receiver: "other" }, receivers: [] },
        }),
      }),
    )
  })
})

describe("silenceForAlert", () => {
  const now = new Date("2026-12-26T12:00:00.000Z")

  it("builds equality matchers from every alert label for one hour", () => {
    const silence = silenceForAlert(nodeDown, { createdBy: "alice@example.test", now })

    expect(silence.matchers).toEqual([
      { name: "alertname", value: "NodeDown", isRegex: false, isEqual: true },
      { name: "cluster", value: "alerted", isRegex: false, isEqual: true },
      { name: "node", value: "ubuntu-alerted", isRegex: false, isEqual: true },
      { name: "severity", value: "critical", isRegex: false, isEqual: true },
    ])
    expect(silence.startsAt).toBe("2026-12-26T12:00:00.000Z")
    expect(silence.endsAt).toBe("2026-12-26T13:00:00.000Z")
    expect(silence.createdBy).toBe("alice@example.test")
    expect(silence.comment).toContain("NodeDown")
  })

  it("falls back to an alertname matcher when the alert has no labels", () => {
    const silence = silenceForAlert({ annotations: { summary: "Boom" } }, { createdBy: "portal", now })
    expect(silence.matchers).toEqual([
      { name: "alertname", value: "Boom", isRegex: false, isEqual: true },
    ])
  })

  it("posts the silence to the Alertmanager silences endpoint", async () => {
    authFetchAtMock.mockResolvedValue(jsonResponse({ silenceID: "silence-1" }))

    await expect(
      createSilence(silenceForAlert(nodeDown, { createdBy: "portal", now })),
    ).resolves.toEqual({ silenceID: "silence-1" })
    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/alertmanager/api/v2/silences",
      expect.objectContaining({ method: "POST" }),
    )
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
    authFetchAtMock.mockResolvedValue(jsonResponse(link))

    await expect(createTelegramLink()).resolves.toEqual(link)
    expect(authFetchAtMock).toHaveBeenCalledWith("https://alertmanager.example.test", "/integrations/telegram/link", {
      method: "POST",
    })
    const init = authFetchAtMock.mock.calls[0][2] as RequestInit
    expect(init.body).toBeUndefined()
  })

  it("unlinks with a POST and no body and returns telegram_linked false", async () => {
    authFetchAtMock.mockResolvedValue(jsonResponse({ telegram_linked: false }))

    await expect(createTelegramUnlink()).resolves.toEqual({ telegram_linked: false })
    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/integrations/telegram/unlink",
      { method: "POST" },
    )
    const init = authFetchAtMock.mock.calls[0][2] as RequestInit
    expect(init.body).toBeUndefined()
  })

  it("reads telegram_linked from the config envelope", async () => {
    authFetchAtMock.mockResolvedValue(
      jsonResponse({ alertmanager_config: { route: {} }, telegram_linked: true }),
    )
    await expect(getTelegramLinked()).resolves.toBe(true)
    expect(authFetchAtMock.mock.calls[0][1]).toBe("/alertmanager/api/v1/alerts")

    authFetchAtMock.mockResolvedValue(
      jsonResponse({ alertmanager_config: { route: {} }, telegram_linked: false }),
    )
    await expect(getTelegramLinked()).resolves.toBe(false)

    authFetchAtMock.mockResolvedValue(jsonResponse({ alertmanager_config: { route: {} } }))
    await expect(getTelegramLinked()).resolves.toBe(false)
  })

  it("keeps listAlerts returning the alerts from the v2 endpoint", async () => {
    authFetchAtMock.mockResolvedValue(jsonResponse([nodeDown]))
    await expect(listAlerts()).resolves.toEqual([nodeDown])
    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/alertmanager/api/v2/alerts",
      { cache: "no-store" },
    )
  })
})

describe("slack linking", () => {
  it("starts Slack connect with format=json and return_to on the configured base, with no tenant/cluster params", async () => {
    const start = {
      url: "https://slack.com/oauth/v2/authorize?state=nonce-1",
      expires_at: "2026-12-31T11:00:00Z",
    }
    authFetchAtMock.mockResolvedValue(jsonResponse(start))

    await expect(
      startSlackConnect("https://portal.example.test/alertconfig/default"),
    ).resolves.toEqual(start)
    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/integrations/slack/start?format=json&return_to=https%3A%2F%2Fportal.example.test%2Falertconfig%2Fdefault",
      {},
    )
    const path = authFetchAtMock.mock.calls[0][1] as string
    expect(path).not.toContain("tenant")
    expect(path).not.toContain("cluster")
  })

  it("reads slack_installed from the config envelope", async () => {
    authFetchAtMock.mockResolvedValue(
      jsonResponse({ alertmanager_config: { route: {} }, slack_installed: true }),
    )
    await expect(getSlackInstalled()).resolves.toBe(true)
    expect(authFetchAtMock.mock.calls[0][1]).toBe("/alertmanager/api/v1/alerts")

    authFetchAtMock.mockResolvedValue(
      jsonResponse({ alertmanager_config: { route: {} }, slack_installed: false }),
    )
    await expect(getSlackInstalled()).resolves.toBe(false)

    authFetchAtMock.mockResolvedValue(jsonResponse({ alertmanager_config: { route: {} } }))
    await expect(getSlackInstalled()).resolves.toBe(false)
  })

  it("unlinks with a POST and no body and returns slack_installed false", async () => {
    authFetchAtMock.mockResolvedValue(jsonResponse({ slack_installed: false }))

    await expect(createSlackUnlink()).resolves.toEqual({ slack_installed: false })
    expect(authFetchAtMock).toHaveBeenCalledWith(
      "https://alertmanager.example.test",
      "/integrations/slack/unlink",
      { method: "POST" },
    )
    const init = authFetchAtMock.mock.calls[0][2] as RequestInit
    expect(init.body).toBeUndefined()
  })
})
