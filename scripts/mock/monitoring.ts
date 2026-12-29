import type { IncomingMessage } from "node:http"
import { MOCK_ALERTMANAGER_CONFIG, MOCK_ALERTS, MOCK_RULE_NAMESPACES } from "./data.ts"
import { readBody, sendJson, type Handler } from "./util.ts"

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
        return sendJson(res, 200, {
          template_files: state.templateFiles,
          alertmanager_config: state.config,
          telegram_linked: false,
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
