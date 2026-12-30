import type { IncomingMessage } from "node:http"
import { randomBytes } from "node:crypto"
import { MOCK_ALERTMANAGER_CONFIG, MOCK_ALERTS, MOCK_RULE_NAMESPACES } from "./data.ts"
import { readBody, sendJson, type Handler } from "./util.ts"

/** Only a fake bot handle may appear in fixtures. */
const MOCK_BOT_USERNAME = "kubehub_mock_bot"
const MOCK_CHAT_ID = 123456789
const LINK_FLIP_DELAY_MS = 4_000

type RuleGroups = Array<Record<string, unknown>>
type AlertConfig = Record<string, unknown>

interface MockSilence {
  id: string
  matchers: Array<{ name: string; value: string; isRegex?: boolean; isEqual?: boolean }>
  endsAt: string
}

interface MockMonitoringState {
  /** namespace -> groups */
  rules: Record<string, RuleGroups>
  /** tenant template files, preserved across config saves */
  templateFiles: Record<string, string>
  config: AlertConfig
  alerts: Array<Record<string, unknown>>
  silences: MockSilence[]
  telegramLinked: boolean
  pendingTelegramLink: { code: string; flipAt: number } | null
  injectedTelegram: boolean
}

function silenceMatches(silence: MockSilence, alert: Record<string, unknown>): boolean {
  const labels = (alert.labels ?? {}) as Record<string, string>
  return silence.matchers.every((matcher) => {
    const actual = labels[matcher.name] ?? ""
    if (matcher.isRegex) {
      try {
        return new RegExp(`^${matcher.value}$`).test(actual)
      } catch {
        return false
      }
    }
    return matcher.isEqual === false ? actual !== matcher.value : actual === matcher.value
  })
}

function groupsOf(body: unknown): RuleGroups {
  const groups = (body as { groups?: unknown })?.groups
  return Array.isArray(groups) ? (groups as RuleGroups) : []
}

function createState(): MockMonitoringState {
  const rules: Record<string, RuleGroups> = {}
  for (const [namespace, body] of Object.entries(MOCK_RULE_NAMESPACES)) {
    rules[namespace] = JSON.parse(JSON.stringify(groupsOf(body)))
  }
  return {
    rules,
    templateFiles: {},
    config: JSON.parse(JSON.stringify(MOCK_ALERTMANAGER_CONFIG)),
    alerts: JSON.parse(JSON.stringify(MOCK_ALERTS)),
    silences: [],
    telegramLinked: false,
    pendingTelegramLink: null,
    injectedTelegram: false,
  }
}

function rootReceiver(config: AlertConfig): Record<string, unknown> | undefined {
  const route = config.route as { receiver?: string } | undefined
  const receivers = config.receivers as Record<string, unknown>[] | undefined
  return receivers?.find((r) => r.name === route?.receiver) ?? receivers?.[0]
}

/** Simulate the webhook storing the chat in the root receiver once flipped. */
function maybeFlipTelegramLink(state: MockMonitoringState): void {
  if (!state.telegramLinked && state.pendingTelegramLink && Date.now() >= state.pendingTelegramLink.flipAt) {
    state.telegramLinked = true
    state.pendingTelegramLink = null
    const root = rootReceiver(state.config)
    if (root) {
      root.telegram_configs = [{ chat_id: MOCK_CHAT_ID }]
      state.injectedTelegram = true
    }
  }
}

function clearTelegramLink(state: MockMonitoringState): void {
  state.telegramLinked = false
  state.pendingTelegramLink = null
  if (state.injectedTelegram) {
    const root = rootReceiver(state.config)
    if (root) delete root.telegram_configs
    state.injectedTelegram = false
  }
}
export function monitoringHandler(): Handler {
  const state = createState()

  return async (req: IncomingMessage, res) => {
    const method = (req.method ?? "GET").toUpperCase()
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`)
    const path = url.pathname

    if (path === "/alertmanager/api/v2/alerts" && method === "GET") {
      const now = Date.now()
      const alerts = state.alerts.map((alert) => {
        const active = state.silences.filter(
          (silence) => Date.parse(silence.endsAt) > now && silenceMatches(silence, alert),
        )
        if (active.length === 0) return alert
        return {
          ...alert,
          status: {
            ...((alert.status as Record<string, unknown> | undefined) ?? {}),
            state: "suppressed",
            silencedBy: active.map((silence) => silence.id),
          },
        }
      })
      return sendJson(res, 200, alerts)
    }

    if (path === "/alertmanager/api/v2/silences" && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8")) as {
        matchers?: MockSilence["matchers"]
        endsAt?: string
      }
      if (!Array.isArray(body.matchers) || body.matchers.length === 0 || !body.endsAt) {
        return sendJson(res, 400, { status: "error", errorType: "bad_data", error: "matchers and endsAt are required" })
      }
      const silence: MockSilence = {
        id: `mock-silence-${state.silences.length + 1}`,
        matchers: body.matchers,
        endsAt: body.endsAt,
      }
      state.silences.push(silence)
      return sendJson(res, 200, { silenceID: silence.id })
    }

    if (path === "/integrations/telegram/link" && method === "POST") {
      const variant =
        url.searchParams.get("variant") ??
        (typeof req.headers["x-mock-telegram-variant"] === "string" ? req.headers["x-mock-telegram-variant"] : undefined)
      const code = randomBytes(16).toString("hex")
      state.pendingTelegramLink = { code, flipAt: Date.now() + LINK_FLIP_DELAY_MS }
      const body: Record<string, string> = {
        code,
        expires_at: new Date(Date.now() + 24 * 3600_000).toISOString(),
      }
      if (variant !== "unconfigured") {
        body.bot_username = MOCK_BOT_USERNAME
        if (variant !== "no-deep-link") {
          body.deep_link = `https://t.me/${MOCK_BOT_USERNAME}?start=${code}`
        }
      }
      return sendJson(res, 200, body)
    }

    if (path === "/integrations/telegram/unlink" && method === "POST") {
      clearTelegramLink(state)
      return sendJson(res, 200, { telegram_linked: false })
    }

    if (path === "/prometheus/config/v1/rules" && method === "GET") {
      return sendJson(res, 200, state.rules)
    }

    const rulesMatch = path.match(/^\/prometheus\/config\/v1\/rules\/([^/]+)$/)
    if (rulesMatch) {
      const namespace = decodeURIComponent(rulesMatch[1])

      if (method === "GET") {
        const groups = state.rules[namespace]
        if (!groups) return sendJson(res, 404, { error: `Rules for namespace ${namespace} not found` })
        return sendJson(res, 200, { [namespace]: groups })
      }

      if (method === "POST") {
        if (namespace === "kubehub") {
          return sendJson(res, 403, { error: `Namespace ${namespace} is read-only` })
        }
        const body = JSON.parse((await readBody(req)).toString("utf8")) as unknown
        if (!Array.isArray(body)) {
          return sendJson(res, 400, { error: "Invalid request body: expected an array of rule groups" })
        }
        state.rules[namespace] = body as RuleGroups
        res.writeHead(202)
        return res.end()
      }

      if (method === "DELETE") {
        if (namespace === "kubehub") {
          return sendJson(res, 403, { error: `Namespace ${namespace} is read-only` })
        }
        if (!state.rules[namespace]) {
          return sendJson(res, 404, { error: `Rules for namespace ${namespace} not found` })
        }
        delete state.rules[namespace]
        res.writeHead(204)
        return res.end()
      }
    }

    if (path === "/alertmanager/api/v1/alerts") {
      if (method === "GET") {
        maybeFlipTelegramLink(state)
        return sendJson(res, 200, {
          template_files: state.templateFiles,
          alertmanager_config: state.config,
          telegram_linked: state.telegramLinked,
          slack_installed: false,
        })
      }

      if (method === "POST") {
        const body = JSON.parse((await readBody(req)).toString("utf8")) as {
          template_files?: Record<string, string>
          alertmanager_config?: AlertConfig
        }
        if (!body?.alertmanager_config?.route) {
          return sendJson(res, 400, { error: "Invalid request body: alertmanager_config.route is required" })
        }
        if (body.template_files) state.templateFiles = body.template_files
        state.config = body.alertmanager_config
        return sendJson(res, 201, {})
      }

      if (method === "DELETE") {
        state.config = {}
        return sendJson(res, 200, {})
      }
    }

    return sendJson(res, 404, { error: `No mock route for ${method} ${path}` })
  }
}
