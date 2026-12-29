import type { IncomingMessage } from "node:http"
import { randomBytes } from "node:crypto"
import { MOCK_ALERTMANAGER_CONFIG, MOCK_ALERTS, MOCK_RULE_NAMESPACES } from "./data.ts"
import { readBody, sendJson, type Handler } from "./util.ts"

/** Only a fake bot handle may appear in fixtures. */
const MOCK_BOT_USERNAME = "kubehub_mock_bot"
const MOCK_CHAT_ID = 123456789
const LINK_FLIP_DELAY_MS = 4_000

const API_BASE = "/apis/monitoring-v202609"

type RuleGroups = Record<string, unknown>
type AlertConfig = Record<string, unknown>

interface MockMonitoringState {
  /** namespace -> { name, groups } */
  rules: RuleGroups
  etags: Map<string, string>
  configs: Map<string, AlertConfig>
  alerts: unknown[]
  telegramLinked: boolean
  pendingTelegramLink: { code: string; flipAt: number } | null
  injectedTelegram: boolean
}

let revision = 0

function nextETag(): string {
  revision += 1
  return `monitoring-etag-${revision}`
}

function createState(): MockMonitoringState {
  const rules: RuleGroups = {}
  for (const [namespace, body] of Object.entries(MOCK_RULE_NAMESPACES)) {
    rules[namespace] = JSON.parse(JSON.stringify(body))
  }
  return {
    rules,
    etags: new Map(),
    configs: new Map([["default", JSON.parse(JSON.stringify(MOCK_ALERTMANAGER_CONFIG))]]),
    alerts: JSON.parse(JSON.stringify(MOCK_ALERTS)),
    telegramLinked: false,
    pendingTelegramLink: null,
    injectedTelegram: false,
  }
}

function checkIfMatch(state: MockMonitoringState, key: string, req: IncomingMessage): string | null {
  const current = state.etags.get(key)
  const ifMatch = req.headers["if-match"]
  if (!current) return null
  if (typeof ifMatch !== "string" || ifMatch !== current) {
    return "Precondition Failed: the supplied If-Match value does not match the current resource"
  }
  return null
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
    const config = state.configs.get("default")
    const root = config ? rootReceiver(config) : undefined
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
    const config = state.configs.get("default")
    const root = config ? rootReceiver(config) : undefined
    if (root) delete root.telegram_configs
    state.injectedTelegram = false
  }
}

export function monitoringHandler(): Handler {
  const state = createState()

  return async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase()
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`)
    const path = url.pathname

    if (!path.startsWith(API_BASE)) {
      return sendJson(res, 404, { error: "Not found" })
    }

    const alertsMatch = path.match(new RegExp(`^${API_BASE}/alerts$`))
    if (alertsMatch && method === "GET") {
      maybeFlipTelegramLink(state)
      return sendJson(res, 200, { alerts: state.alerts, telegram_linked: state.telegramLinked })
    }

    if (path === `${API_BASE}/integrations/telegram/link` && method === "POST") {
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

    if (path === `${API_BASE}/integrations/telegram/unlink` && method === "POST") {
      clearTelegramLink(state)
      return sendJson(res, 200, { message: "Telegram unlinked" })
    }

    if (path === `${API_BASE}/rules` && method === "GET") {
      const namespaces = Object.entries(state.rules).map(([namespace, body]) => ({
        namespace,
        groups: (body as { groups?: unknown[] }).groups ?? [],
      }))
      return sendJson(res, 200, namespaces)
    }

    const rulesMatch = path.match(new RegExp(`^${API_BASE}/rules/([^/]+)$`))
    if (rulesMatch) {
      const namespace = decodeURIComponent(rulesMatch[1])
      const key = `rules/${namespace}`

      if (method === "GET") {
        const body = state.rules[namespace]
        if (!body) return sendJson(res, 404, { error: `Rules for namespace ${namespace} not found` })
        res.setHeader("ETag", state.etags.get(key) ?? nextETag())
        return sendJson(res, 200, body)
      }

      if (method === "PUT") {
        const conflict = checkIfMatch(state, key, req)
        if (conflict) return sendJson(res, 412, { error: conflict })
        const body = JSON.parse((await readBody(req)).toString("utf8")) as { groups?: unknown[] }
        if (!body || typeof body !== "object") {
          return sendJson(res, 400, { error: "Invalid request body" })
        }
        const created = !state.rules[namespace]
        const stored = { name: namespace, groups: body.groups ?? [] }
        state.rules[namespace] = stored
        const etag = nextETag()
        state.etags.set(key, etag)
        res.setHeader("ETag", etag)
        return sendJson(res, 200, { message: `${created ? "Created" : "Updated"} rules for namespace ${namespace}` })
      }

      if (method === "DELETE") {
        const conflict = checkIfMatch(state, key, req)
        if (conflict) return sendJson(res, 412, { error: conflict })
        if (!state.rules[namespace]) {
          return sendJson(res, 404, { error: `Rules for namespace ${namespace} not found` })
        }
        delete state.rules[namespace]
        state.etags.delete(key)
        res.writeHead(204)
        return res.end()
      }
    }

    const configMatch = path.match(new RegExp(`^${API_BASE}/alertconfig/([^/]+)$`))
    if (configMatch) {
      const name = decodeURIComponent(configMatch[1])
      const key = `alertconfig/${name}`

      if (method === "GET") {
        const config = state.configs.get(name)
        if (!config) return sendJson(res, 404, { error: `Alertmanager config ${name} not found` })
        res.setHeader("ETag", state.etags.get(key) ?? nextETag())
        return sendJson(res, 200, config)
      }

      if (method === "PUT") {
        const conflict = checkIfMatch(state, key, req)
        if (conflict) return sendJson(res, 412, { error: conflict })
        const body = JSON.parse((await readBody(req)).toString("utf8")) as AlertConfig
        if (!body?.route) {
          return sendJson(res, 400, { error: "Invalid request body: route is required" })
        }
        state.configs.set(name, body)
        const etag = nextETag()
        state.etags.set(key, etag)
        res.setHeader("ETag", etag)
        return sendJson(res, 200, { message: `Updated alertmanager config ${name}` })
      }
    }

    return sendJson(res, 404, { error: `No mock route for ${method} ${path}` })
  }
}
