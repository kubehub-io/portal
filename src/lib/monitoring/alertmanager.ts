import type {
  AlertmanagerConfig,
  AlertmanagerReceiver,
  AlertmanagerRoute,
} from "@/lib/api/monitoring"
import { isDuration } from "@/lib/monitoring/duration"

export type ReceiverType = "msteams" | "telegram" | "slack" | "email" | "webhook"

export const RECEIVER_TYPES: { id: ReceiverType; label: string; description: string }[] = [
  {
    id: "msteams",
    label: "MS Teams",
    description: "Post alerts into a Microsoft Teams channel through an incoming webhook",
  },
  {
    id: "telegram",
    label: "Telegram",
    description: "Send alerts to a connected private Telegram chat",
  },
  {
    id: "slack",
    label: "Slack",
    description: "Send alerts to a channel in the connected Slack workspace",
  },
  {
    id: "email",
    label: "Email",
    description: "Send alerts by email",
  },
  {
    id: "webhook",
    label: "Webhook",
    description: "Post alerts to an arbitrary HTTP endpoint",
  },
]

export type ReceiverConfigKey =
  | "msteams_configs"
  | "telegram_configs"
  | "slack_configs"
  | "email_configs"
  | "webhook_configs"

export const RECEIVER_CONFIG_KEY: Record<ReceiverType, ReceiverConfigKey> = {
  msteams: "msteams_configs",
  telegram: "telegram_configs",
  slack: "slack_configs",
  email: "email_configs",
  webhook: "webhook_configs",
}

/**
 * Name of the receiver created for a linked Slack workspace. The name is
 * the identity used to avoid adding it twice: once a receiver with this
 * exact (trimmed) name exists, it is left as the user configured it.
 */
export const SLACK_BOT_RECEIVER_NAME = "kubehub-slack-bot"

/**
 * Return a config with the kubehub-slack-bot Slack receiver present,
 * appending `{ name: SLACK_BOT_RECEIVER_NAME, slack_configs: [{}] }` when
 * no receiver already has that name. The entry is intentionally empty of
 * credentials: the backend strips `api_url`/`app_token` on save and
 * injects the installed bot token as `app_token` when rendering for the
 * distributor, so the user only supplies a channel. Returns the input
 * unchanged when a receiver with that name already has a Slack config;
 * an existing receiver with that name but no Slack config (for example
 * after stripTelegramFromSlackBotReceiver removed a phantom Telegram
 * entry) gains a single empty Slack config in place instead of a
 * duplicate receiver.
 */
export function ensureSlackBotReceiver(config: AlertmanagerConfig): AlertmanagerConfig {
  const receivers = config.receivers ?? []
  const existingIndex = receivers.findIndex((r) => r.name?.trim() === SLACK_BOT_RECEIVER_NAME)
  if (existingIndex === -1) {
    return {
      ...config,
      receivers: [...receivers, { name: SLACK_BOT_RECEIVER_NAME, slack_configs: [{}] }],
    }
  }
  if ((receivers[existingIndex].slack_configs?.length ?? 0) > 0) return config
  return {
    ...config,
    receivers: receivers.map((r, i) => (i === existingIndex ? { ...r, slack_configs: [{}] } : r)),
  }
}

/**
 * Remove `telegram_configs` from the receiver named exactly
 * kubehub-slack-bot, leaving every other receiver (including
 * kubehub-telegram-bot and custom receivers with Telegram) untouched.
 *
 * Why: the backend merges the linked Telegram chat into the root
 * receiver on every served config, whatever that receiver is for. When
 * kubehub-slack-bot is the root, it comes back carrying a Telegram
 * entry it never had in the saved config; seeding/saving that verbatim
 * renders a Telegram section on the Slack receiver and persists a
 * phantom Telegram destination on it (duplicate delivery). There is no
 * marker distinguishing such an injected entry from a saved one, and
 * the Portal UI offers no way to add Telegram to a receiver explicitly
 * (Telegram is excluded from the add menus, arriving only via the
 * backend render), so the exact reserved name is kept Telegram-free.
 * Other destination types a user may have configured on that receiver
 * are left alone. Returns the input unchanged when no exact-name
 * receiver carries Telegram configs.
 */
export function stripTelegramFromSlackBotReceiver(config: AlertmanagerConfig): AlertmanagerConfig {
  const receivers = config.receivers ?? []
  const hasPhantomTelegram = receivers.some(
    (r) => r.name?.trim() === SLACK_BOT_RECEIVER_NAME && (r.telegram_configs?.length ?? 0) > 0,
  )
  if (!hasPhantomTelegram) return config
  return {
    ...config,
    receivers: receivers.map((r) => {
      if (r.name?.trim() !== SLACK_BOT_RECEIVER_NAME || !r.telegram_configs?.length) return r
      const next = { ...r }
      delete next.telegram_configs
      return next
    }),
  }
}

/**
 * Return a config without the kubehub-slack-bot receiver (the receiver
 * that only exists because Slack was linked), leaving every other
 * receiver — including manually added Slack receivers under other names —
 * untouched. Returns the input unchanged when it is not present. Callers
 * repoint the root route with ensureRouteReceiver.
 */
export function removeSlackBotReceiver(config: AlertmanagerConfig): AlertmanagerConfig {
  const receivers = config.receivers ?? []
  if (!receivers.some((r) => r.name?.trim() === SLACK_BOT_RECEIVER_NAME)) return config
  return {
    ...config,
    receivers: receivers.filter((r) => r.name?.trim() !== SLACK_BOT_RECEIVER_NAME),
  }
}

export function receiverTypeLabel(type: ReceiverType): string {
  return RECEIVER_TYPES.find((t) => t.id === type)?.label ?? type
}

export function isReceiverType(value: unknown): value is ReceiverType {
  return RECEIVER_TYPES.some((t) => t.id === value)
}

/** Every receiver type that is actually configured on this receiver. */
export function receiverTypes(receiver: AlertmanagerReceiver): ReceiverType[] {
  return RECEIVER_TYPES.filter((t) => (receiver[RECEIVER_CONFIG_KEY[t.id]]?.length ?? 0) > 0).map((t) => t.id)
}

export function primaryReceiverType(receiver: AlertmanagerReceiver): ReceiverType | undefined {
  return receiverTypes(receiver)[0]
}

export function getReceiverConfigs<T>(receiver: AlertmanagerReceiver, type: ReceiverType): T[] {
  return (receiver[RECEIVER_CONFIG_KEY[type]] as T[] | undefined) ?? []
}

export function withReceiverConfigs<T>(
  receiver: AlertmanagerReceiver,
  type: ReceiverType,
  configs: T[],
): AlertmanagerReceiver {
  return { ...receiver, [RECEIVER_CONFIG_KEY[type]]: configs }
}

/** A receiver holding a single, empty config of the given type. */
export function emptyReceiver(type: ReceiverType, name: string): AlertmanagerReceiver {
  return withReceiverConfigs({ name }, type, [{}])
}

export function uniqueReceiverName(receivers: AlertmanagerReceiver[]): string {
  const taken = new Set(receivers.map((r) => r.name))
  let n = receivers.length + 1
  let candidate = `receiver-${n}`
  while (taken.has(candidate)) {
    n += 1
    candidate = `receiver-${n}`
  }
  return candidate
}

export function parseGroupBy(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
}

export function formatGroupBy(groupBy?: string[]): string {
  return (groupBy ?? []).join(", ")
}

export const DEFAULT_ROUTE: AlertmanagerRoute = {
  receiver: "",
  group_by: ["alertname"],
  group_wait: "30s",
  group_interval: "5m",
  repeat_interval: "4h",
}

export function normalizeRoute(route?: AlertmanagerRoute): AlertmanagerRoute {
  return { ...DEFAULT_ROUTE, ...(route ?? {}) }
}

/**
 * Point the root route at an existing receiver. With exactly one receiver
 * the root route is always that receiver (it receives all alerts); with
 * several, a missing or dangling root falls back to the first named
 * receiver so the route never points at a receiver that does not exist.
 * A still-valid root in multi-receiver mode is left untouched, as is a
 * config whose receivers are all unnamed (mid-rename in the editor).
 */
export function ensureRouteReceiver(config: AlertmanagerConfig): AlertmanagerConfig {
  const receivers = config.receivers ?? []
  const route = { ...(config.route ?? {}) }
  const named = receivers.filter((r) => r.name?.trim())
  if (receivers.length === 1 && named.length === 1) {
    route.receiver = named[0].name?.trim()
  } else if (receivers.length > 1) {
    const current = route.receiver?.trim() ?? ""
    if (!current || !receivers.some((r) => r.name?.trim() === current)) {
      if (named.length > 0) route.receiver = named[0].name?.trim()
    }
  }
  return { ...config, route, receivers }
}

/** Every receiver name referenced by a route tree (root plus child routes, recursively). */
export function routeReceiverNames(route?: AlertmanagerRoute): string[] {
  if (!route) return []
  const names: string[] = []
  const own = route.receiver?.trim()
  if (own) names.push(own)
  for (const child of route.routes ?? []) {
    names.push(...routeReceiverNames(child))
  }
  return names
}

/**
 * Receivers no route points at. Configuring a receiver alone does not
 * route alerts to it: the root receiver gets alerts not matched by a
 * child route, so an unreferenced receiver silently receives nothing.
 * A sole receiver is never unreachable (it is auto-pointed as root on
 * save), and unnamed receivers are skipped (they cannot be referenced).
 */
export function unreachableReceivers(config: AlertmanagerConfig): AlertmanagerReceiver[] {
  const receivers = config.receivers ?? []
  if (receivers.length <= 1) return []
  const referenced = new Set(routeReceiverNames(config.route))
  return receivers.filter((r) => {
    const name = r.name?.trim()
    return Boolean(name) && !referenced.has(name as string)
  })
}

/**
 * Convert one served matcher entry to the standard Alertmanager matcher
 * string form (`severity="critical"`, `service=~"a|b"`, …). String
 * entries pass through; object entries ({name, value, isRegex/isEqual},
 * as in the silence-matcher shape) are rendered to a string; anything
 * else is returned untouched so validation can flag it.
 */
function matcherEntryToString(entry: unknown): unknown {
  if (typeof entry === "string") return entry
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry
  const obj = entry as { name?: unknown; value?: unknown; isRegex?: unknown; isEqual?: unknown }
  if (typeof obj.name !== "string" || !obj.name.trim()) return entry
  const isRegex = obj.isRegex === true
  const isEqual = obj.isEqual !== false
  const op = isRegex ? (isEqual ? "=~" : "!~") : isEqual ? "=" : "!="
  const value = obj.value === undefined || obj.value === null ? "" : String(obj.value)
  return `${obj.name.trim()}${op}${JSON.stringify(value)}`
}

/**
 * Whether a value is a usable Alertmanager label matcher string: a bare
 * label name, or `name (=|!=|=~|!~) value` with a quoted or single-token
 * unquoted value. Empty strings are not valid matchers (an empty
 * matcher list, not an empty entry, is the match-all form).
 */
export function isValidMatcher(value: unknown): boolean {
  if (typeof value !== "string") return false
  const matcher = value.trim()
  if (!matcher) return false
  return /^[A-Za-z_][A-Za-z0-9_]*(?:\s*(?:=~|!~|!=|=)\s*(?:"(?:[^"\\]|\\.)*"|[^\s"]+))?$/.test(matcher)
}

/**
 * Rewrite every route node's matchers to string form, preserving all
 * other fields. The root node is the exception: it must match all
 * alerts, so any matchers/match/match_re served on it are dropped at
 * seed (children carry matchers+continue, never the root).
 */
function normalizeRouteTree(route: AlertmanagerRoute, isRoot = true): AlertmanagerRoute {
  const next: AlertmanagerRoute = { ...route }
  if (isRoot) {
    delete next.matchers
    delete next.match
    delete next.match_re
  } else if (Array.isArray(next.matchers)) {
    next.matchers = next.matchers.map((m) => matcherEntryToString(m)) as string[]
  }
  if (Array.isArray(next.routes)) {
    next.routes = next.routes.map((child) => normalizeRouteTree(child, false))
  }
  return next
}

/**
 * Clean one route node for saving, recursively. Receiver/matchers are
 * trimmed, empty matcher rows and empty matcher/group lists are omitted
 * (an absent matchers field is the match-all form), matcher objects are
 * converted to strings, and every other field present on the node —
 * timing/grouping overrides, legacy match/match_re, labels, time
 * intervals, nested routes and unknown served fields — is preserved
 * exactly; nothing is forced into child routes. The root node must
 * match all alerts, so matchers/match/match_re are stripped from it
 * (isRoot) rather than sent.
 */
function sanitizeRoute(route: AlertmanagerRoute, isRoot = false): AlertmanagerRoute {
  const next: AlertmanagerRoute = { ...route }
  if (isRoot) {
    delete next.matchers
    delete next.match
    delete next.match_re
  }
  if (typeof next.receiver === "string") {
    next.receiver = next.receiver.trim()
    if (next.receiver === "") delete next.receiver
  }
  if (!isRoot && Array.isArray(next.matchers)) {
    const cleaned = next.matchers
      .map((m) => {
        const converted = matcherEntryToString(m)
        return typeof converted === "string" ? converted.trim() : converted
      })
      .filter((m) => typeof m !== "string" || m.length > 0)
    if (cleaned.length > 0) next.matchers = cleaned as string[]
    else delete next.matchers
  }
  if (Array.isArray(next.group_by)) {
    const cleaned = next.group_by
      .map((g) => (typeof g === "string" ? g.trim() : g))
      .filter((g) => typeof g !== "string" || g.length > 0)
    if (cleaned.length > 0) next.group_by = cleaned as string[]
    else delete next.group_by
  }
  for (const field of ["match", "match_re"] as const) {
    const value = next[field]
    if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0) {
      delete next[field]
    }
  }
  if (typeof next.continue !== "boolean") delete next.continue
  if (Array.isArray(next.routes)) {
    const cleaned = next.routes.map((child) => sanitizeRoute(child, false))
    if (cleaned.length > 0) next.routes = cleaned
    else delete next.routes
  }
  return next
}

export function normalizeConfig(config?: AlertmanagerConfig): AlertmanagerConfig {
  const receivers = (config?.receivers ?? []).map((r) => ({ ...r }))
  const route = normalizeRoute(config?.route)
  // Draft seeding cleans a phantom backend-injected Telegram entry off
  // the reserved kubehub-slack-bot receiver (see
  // stripTelegramFromSlackBotReceiver), rewrites served matcher objects
  // to matcher strings, and keeps every other receiver/field.
  const cleaned = stripTelegramFromSlackBotReceiver({ route, receivers })
  return ensureRouteReceiver({ ...cleaned, route: normalizeRouteTree(cleaned.route) })
}

function isEmptyValue(value: unknown): boolean {
  return value === undefined || value === null || value === ""
}

/** Linked entries come back with a numeric chat_id; numeric strings are accepted too. */
function isValidChatId(value: unknown): boolean {
  if (typeof value === "number") return Number.isInteger(value)
  if (typeof value === "string" && value.trim() !== "") return /^-?\d+$/.test(value.trim())
  return false
}

function compact<T extends Record<string, unknown>>(config: T): T {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(config)) {
    if (isEmptyValue(value)) continue
    if (key === "max_alerts" && typeof value === "number" && Number.isNaN(value)) continue
    out[key] = value
  }
  return out as T
}

/** Strip empty fields and empty receivers so the PUT payload matches the schema. */
export function sanitizeConfig(config: AlertmanagerConfig): AlertmanagerConfig {
  const receivers = (config.receivers ?? [])
    .map((receiver) => {
      const next: AlertmanagerReceiver = { ...receiver }
      // A phantom Telegram entry on the reserved kubehub-slack-bot
      // receiver (backend root injection, see
      // stripTelegramFromSlackBotReceiver) must never be sent back.
      const isSlackBotReceiver = receiver.name?.trim() === SLACK_BOT_RECEIVER_NAME
      for (const type of RECEIVER_TYPES) {
        const key = RECEIVER_CONFIG_KEY[type.id]
        if (isSlackBotReceiver && type.id === "telegram") {
          delete next[key]
          continue
        }
        const configs = getReceiverConfigs<Record<string, unknown>>(receiver, type.id)
        if (configs.length > 0) {
          next[key] = configs.map((config) => {
            const cleaned = compact(config)
            // The bots are configured server-side; a token must never be sent.
            // (The backend strips these on save too and injects the installed
            // Slack token as app_token/channel credentials when rendering.)
            if (type.id === "telegram") delete cleaned.bot_token
            if (type.id === "slack") {
              delete cleaned.api_url
              delete cleaned.api_url_file
              delete cleaned.app_token
              delete cleaned.app_token_file
              delete cleaned.bot_token
              delete cleaned.bot_token_file
            }
            return cleaned
          }) as never
        } else {
          delete next[key]
        }
      }
      return next
    })
    .filter((receiver) => receiverTypes(receiver).length > 0)
    .map((receiver) => ({ ...receiver, name: receiver.name?.trim() }))

  const route = sanitizeRoute(normalizeRoute(config.route), true)
  if (typeof route.receiver === "string") route.receiver = route.receiver.trim()
  if (isEmptyValue(route.receiver)) delete route.receiver
  if (!route.group_by || route.group_by.length === 0) delete route.group_by

  // A single surviving receiver receives all alerts, so the root route is
  // pointed at it on save instead of trapping the user in a validation
  // error; with several receivers a missing/dangling root falls back to
  // the first receiver.
  return ensureRouteReceiver({ route, receivers })
}

export type ConfigErrors = Record<string, string>

export interface ValidateConfigOptions {
  /**
   * Whether Slack is installed (linked) for this tenant, from
   * `slack_installed` in the config envelope. `undefined` means unknown
   * (status still loading, or a caller that does not know): Slack entries
   * are then judged on their channel alone. `false` rejects every Slack
   * entry, mirroring how an unlinked Telegram entry (no server-injected
   * chat_id) cannot save — without an installed bot token the backend
   * has no credential to inject and delivery would fail.
   */
  slackInstalled?: boolean
}

export function validateConfig(config: AlertmanagerConfig, options: ValidateConfigOptions = {}): ConfigErrors {
  const errors: ConfigErrors = {}
  const receivers = config.receivers ?? []

  const names = new Set<string>()
  receivers.forEach((receiver, index) => {
    const key = `receivers.${index}.name`
    const name = receiver.name?.trim() ?? ""
    if (!name) {
      errors[key] = "Name is required"
    } else if (names.has(name)) {
      errors[key] = "Name must be unique"
    } else {
      names.add(name)
    }

    const types = receiverTypes(receiver)
    if (types.length === 0) {
      errors[`receivers.${index}.type`] = "Configure at least one receiver type"
    }

    types.forEach((type) => {
      getReceiverConfigs<Record<string, unknown>>(receiver, type).forEach((entry, entryIndex) => {
        const base = `receivers.${index}.${type}.${entryIndex}`
        switch (type) {
          case "msteams":
            if (!isHttpUrl(entry.webhook_url as string)) {
              errors[`${base}.webhook_url`] = "A valid https webhook URL is required"
            }
            break
          case "telegram":
            // Telegram is linked server-side (see the Telegram section); a
            // manually added empty entry has no chat_id and must not save.
            if (!isValidChatId(entry.chat_id)) {
              errors[`${base}.chat_id`] = "Telegram is not connected — connect Telegram to finish setup"
            }
            break
          case "slack": {
            // Slack is linked server-side (see the Slack section); the
            // backend injects the installed bot token and strips any
            // credential fields, keeping only the user-supplied channel.
            // An entry with no channel has no destination, and any entry
            // is undeliverable while Slack is not installed.
            const channel = (entry.channel as string) ?? ""
            if (options.slackInstalled === false) {
              errors[`${base}.channel`] = "Slack is not connected — connect Slack to finish setup"
            } else if (!channel.trim()) {
              errors[`${base}.channel`] = "A Slack channel is required"
            }
            break
          }
          case "email": {
            const to = (entry.to as string) ?? ""
            if (!isEmail(to)) {
              errors[`${base}.to`] = "A valid email address is required"
            }
            break
          }
          case "webhook":
            if (!isHttpUrl(entry.url as string)) {
              errors[`${base}.url`] = "A valid http(s) URL is required"
            }
            if (typeof entry.max_alerts === "number" && entry.max_alerts < 0) {
              errors[`${base}.max_alerts`] = "Must be 0 or greater"
            }
            break
        }
      })
    })
  })

  if (receivers.length === 0) {
    errors.receivers = "Add at least one receiver"
  }

  const routeReceiver = config.route?.receiver
  // With exactly one receiver the root route is auto-pointed at it on
  // save (sanitizeConfig), so a stale value here must not trap the user.
  if (receivers.length !== 1 && routeReceiver && !receivers.some((r) => r.name === routeReceiver)) {
    errors["route.receiver"] = "Route must point at an existing receiver"
  }

  // Route tree: child policies must name an existing receiver and carry
  // only well-formed matchers; timing/group fields are checked wherever
  // present. Duplicate policies are allowed (Alertmanager permits them;
  // first-match/continue semantics decide delivery), so none are flagged.
  const receiverNameSet = new Set(
    receivers.map((r) => r.name?.trim()).filter((n): n is string => Boolean(n)),
  )
  const validateRouteNode = (route: AlertmanagerRoute | undefined, path: string, isRoot: boolean) => {
    if (!route) return
    if (!isRoot) {
      const childReceiver = route.receiver?.trim() ?? ""
      if (!childReceiver) {
        errors[`${path}.receiver`] = "Select a receiver for this policy"
      } else if (!receiverNameSet.has(childReceiver)) {
        errors[`${path}.receiver`] = "Policy receiver must point at an existing receiver"
      }
    } else {
      // The root route must match all alerts; matchers live on children.
      // (Sanitize strips these before save, so the form never sends them;
      // a raw config carrying them is flagged here rather than at Mimir
      // load time, where the backend would only fall back silently.)
      if (Array.isArray(route.matchers) && route.matchers.length > 0) {
        errors[`${path}.matchers`] = "Root route must match all alerts — remove its matchers"
      }
      for (const field of ["match", "match_re"] as const) {
        const value = route[field]
        if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0) {
          errors[`${path}.${field}`] = "Root route must match all alerts — remove its legacy matchers"
        }
      }
    }
    if (route.matchers !== undefined) {
      if (!Array.isArray(route.matchers)) {
        errors[`${path}.matchers`] = "Matchers must be a list"
      } else {
        route.matchers.forEach((matcher, matcherIndex) => {
          if (!isValidMatcher(matcher)) {
            errors[`${path}.matchers.${matcherIndex}`] = 'Use a matcher such as severity="critical"'
          }
        })
      }
    }
    if (route.continue !== undefined && typeof route.continue !== "boolean") {
      errors[`${path}.continue`] = "Continue must be true or false"
    }
    for (const field of ["match", "match_re"] as const) {
      const value = route[field]
      if (value !== undefined && (value === null || typeof value !== "object" || Array.isArray(value))) {
        errors[`${path}.${field}`] = "Legacy matchers must be a label/value map"
      }
    }
    if (route.group_by !== undefined) {
      if (!Array.isArray(route.group_by)) {
        errors[`${path}.group_by`] = "Group by must be a list of labels"
      } else {
        route.group_by.forEach((label, labelIndex) => {
          if (typeof label !== "string" || !label.trim()) {
            errors[`${path}.group_by.${labelIndex}`] = "Group by labels must be non-empty"
          }
        })
      }
    }
    for (const field of ["group_wait", "group_interval", "repeat_interval"] as const) {
      const value = route[field]
      if (value && !isDuration(value)) {
        errors[`${path}.${field}`] = "Use a duration such as 30s, 5m or 1h30m"
      }
    }
    if (route.routes !== undefined) {
      if (!Array.isArray(route.routes)) {
        errors[`${path}.routes`] = "Child policies must be a list"
      } else {
        route.routes.forEach((child, childIndex) =>
          validateRouteNode(child, `${path}.routes.${childIndex}`, false),
        )
      }
    }
  }
  validateRouteNode(config.route, "route", true)

  return errors
}

export function isHttpUrl(value?: string): boolean {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}
