import { authFetchAt } from "@/lib/api/http"
import { getConfig } from "@/lib/config"

/**
 * Monitoring API client (swagger/monitoring-v202612.yaml). The service lives
 * on its own host, configured via `monitoringConfig.apiUrl` in config.json
 * (origin only); calls use the portal bearer token but never go through the
 * control-plane apiUrl or the adminapis surface.
 */
async function monitoringFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const { monitoringConfig } = await getConfig()
  const base = (monitoringConfig?.apiUrl ?? "").replace(/\/+$/, "")
  return authFetchAt(base, path, options)
}

/** Read-only system rule namespace served by the ruler API; never editable here. */
export const SYSTEM_RULE_NAMESPACE = "kubehub"

// ── Alerts ───────────────────────────────────────────────

/**
 * An alert as returned by `GET /alertmanager/api/v2/alerts`: the standard
 * Alertmanager v2 payload, plus the merged-in top-level `region` of the
 * monitoring underlay. The legacy `state`/`activeAt` fields are kept as
 * fallbacks for older payloads.
 */
export interface Alert {
  labels?: Record<string, string>
  annotations?: Record<string, string>
  status?: {
    /** active | suppressed | unprocessed */
    state?: string
    silencedBy?: string[]
    inhibitedBy?: string[]
    mutedBy?: string[]
  }
  startsAt?: string
  endsAt?: string
  updatedAt?: string
  generatorURL?: string
  fingerprint?: string
  receivers?: { name?: string }[]
  /** legacy top-level state, used when status.state is absent */
  state?: string
  /** legacy start timestamp, used when startsAt is absent */
  activeAt?: string
  value?: string
  /** monitoring underlay region this alert came from */
  region?: string
  [key: string]: unknown
}

export type AlertSeverity = "critical" | "warning" | "info" | "none"

const SEVERITY_ORDER: Record<AlertSeverity, number> = {
  none: 0,
  info: 1,
  warning: 2,
  critical: 3,
}

export const ALERT_SEVERITIES: AlertSeverity[] = ["critical", "warning", "info", "none"]

export function getAlertSeverity(alert: Alert): AlertSeverity {
  const raw = (alert.labels?.severity ?? "none").trim().toLowerCase()
  if (raw in SEVERITY_ORDER) return raw as AlertSeverity
  // Treat page/p1 style severities as critical, everything informational as info.
  if (raw.startsWith("page") || raw.startsWith("p1")) return "critical"
  if (raw.startsWith("p2") || raw.startsWith("p3")) return "warning"
  return "none"
}

export function highestSeverity(alerts: Alert[]): AlertSeverity {
  return alerts.reduce<AlertSeverity>(
    (highest, alert) => {
      const severity = getAlertSeverity(alert)
      return SEVERITY_ORDER[severity] > SEVERITY_ORDER[highest] ? severity : highest
    },
    "none",
  )
}

export function alertName(alert: Alert): string {
  return alert.labels?.alertname ?? alert.annotations?.summary ?? "Unknown alert"
}

export function countBySeverity(alerts: Alert[]): Record<AlertSeverity, number> {
  const counts: Record<AlertSeverity, number> = { critical: 0, warning: 0, info: 0, none: 0 }
  for (const alert of alerts) counts[getAlertSeverity(alert)] += 1
  return counts
}

/** Raw lifecycle state, preferring `status.state` over the legacy top-level field. */
export function alertState(alert: Alert): string {
  return (alert.status?.state ?? alert.state ?? "").trim().toLowerCase()
}

/** When the alert started firing. */
export function alertStartsAt(alert: Alert): string | undefined {
  return alert.startsAt ?? alert.activeAt
}

/** When the alert stopped firing, if it already resolved. */
export function alertEndsAt(alert: Alert): string | undefined {
  if (!alert.endsAt) return undefined
  return alert.endsAt
}

/**
 * Whether the alert is still firing: not suppressed/unprocessed and not already
 * past its end time.
 */
export function isAlertActive(alert: Alert, now = Date.now()): boolean {
  const state = alertState(alert)
  if (state && state !== "active") return false
  const endsAt = alertEndsAt(alert)
  if (endsAt) {
    const ended = new Date(endsAt).getTime()
    if (!Number.isNaN(ended) && ended <= now) return false
  }
  return true
}

/** The most specific entity label available for an alert. */
export function alertEntity(alert: Alert): string | undefined {
  const labels = alert.labels
  if (!labels) return undefined
  return labels.instance ?? labels.pod ?? labels.node ?? labels.container ?? labels.job
}

/** How long the alert has been firing, as a human readable string. */
export function formatAlertAge(alert: Alert, now = Date.now()): string {
  const startsAt = alertStartsAt(alert)
  if (!startsAt) return "-"
  const started = new Date(startsAt).getTime()
  if (Number.isNaN(started)) return startsAt
  const ms = now - started
  if (ms < 0) return "just now"
  const totalSec = Math.floor(ms / 1000)
  if (totalSec < 60) return `${totalSec}s`
  const m = Math.floor(totalSec / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

export interface AlertsQuery {
  /** Alertmanager matcher syntax, forwarded verbatim to every underlay. */
  filter?: string[]
  receiver?: string[]
  /** Matcher syntax narrowing by receiver, as `receiver_matchers[]`. */
  receiverMatchers?: string[]
  silenced?: boolean
  active?: boolean
  inhibited?: boolean
  unprocessed?: boolean
}

function buildAlertQuery(params?: AlertsQuery): string {
  if (!params) return ""
  const search = new URLSearchParams()
  for (const filter of params.filter ?? []) search.append("filter", filter)
  for (const receiver of params.receiver ?? []) search.append("receiver", receiver)
  for (const matcher of params.receiverMatchers ?? []) search.append("receiver_matchers[]", matcher)
  if (params.silenced !== undefined) search.set("silenced", String(params.silenced))
  if (params.active !== undefined) search.set("active", String(params.active))
  if (params.inhibited !== undefined) search.set("inhibited", String(params.inhibited))
  if (params.unprocessed !== undefined) search.set("unprocessed", String(params.unprocessed))
  const qs = search.toString()
  return qs ? `?${qs}` : ""
}

export async function listAlerts(params?: AlertsQuery): Promise<Alert[]> {
  // This endpoint is polled, so it must never be served from the HTTP cache.
  const res = await monitoringFetch(`/alertmanager/api/v2/alerts${buildAlertQuery(params)}`, { cache: "no-store" })
  const data = (await res.json()) as Alert[] | { alerts?: Alert[] }
  return Array.isArray(data) ? data : (data.alerts ?? [])
}

// ── Silences (dismissing alerts) ─────────────────────────

export interface SilenceMatcher {
  name: string
  value: string
  isRegex?: boolean
  isEqual?: boolean
}

export interface CreateSilenceRequest {
  matchers: SilenceMatcher[]
  startsAt: string
  endsAt: string
  createdBy: string
  comment: string
}

export interface CreateSilenceResponse {
  silenceID?: string
}

/** How long a one-click dismiss silences an alert. */
export const SILENCE_DURATION_MS = 60 * 60 * 1000

/**
 * Silence that dismisses exactly this alert: one equality matcher per alert
 * label, so other alerts sharing only `alertname` stay firing.
 */
export function silenceForAlert(
  alert: Alert,
  options: {
    createdBy: string
    durationMs?: number
    comment?: string
    now?: Date
  },
): CreateSilenceRequest {
  const now = options.now ?? new Date()
  const duration = options.durationMs ?? SILENCE_DURATION_MS
  const labels = alert.labels ?? {}
  const matchers: SilenceMatcher[] =
    Object.entries(labels).length > 0
      ? Object.entries(labels).map(([name, value]) => ({ name, value, isRegex: false, isEqual: true }))
      : [{ name: "alertname", value: alertName(alert), isRegex: false, isEqual: true }]
  return {
    matchers,
    startsAt: now.toISOString(),
    endsAt: new Date(now.getTime() + duration).toISOString(),
    createdBy: options.createdBy,
    comment: options.comment ?? `Dismissed from Portal: ${alertName(alert)}`,
  }
}

export async function createSilence(req: CreateSilenceRequest): Promise<CreateSilenceResponse> {
  const res = await monitoringFetch(`/alertmanager/api/v2/silences`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  })
  return (await res.json()) as CreateSilenceResponse
}

// ── Rules ────────────────────────────────────────────────

export interface MonitoringRule {
  /** alert name; recording rules use `record` instead */
  alert?: string
  /** recording rule name */
  record?: string
  expr?: string
  /** pending duration, Prometheus duration syntax (e.g. "5m") */
  for?: string
  labels?: Record<string, string>
  annotations?: Record<string, string>
}

export interface RuleGroup {
  name?: string
  /** evaluation interval, Prometheus duration syntax (e.g. "30s") */
  interval?: string
  rules?: MonitoringRule[]
}

export interface CreateRuleRequest {
  name?: string
  groups?: RuleGroup[]
}

export interface NamespaceRules {
  namespace: string
  groups: RuleGroup[]
  /** True only for the read-only system namespace (kubehub). */
  readOnly?: boolean
}

/**
 * List rule namespaces. The ruler API returns a namespace -> groups map. The
 * read-only system namespace is included and marked `readOnly` so the UI can
 * display it without offering editing.
 */
export async function listRuleNamespaces(): Promise<NamespaceRules[]> {
  const res = await monitoringFetch(`/prometheus/config/v1/rules`)
  const data = (await res.json()) as Record<string, RuleGroup[]>
  return Object.entries(data ?? {})
    .map(([namespace, groups]) => ({
      namespace,
      groups,
      ...(namespace === SYSTEM_RULE_NAMESPACE ? { readOnly: true } : {}),
    }))
    .sort((a, b) => a.namespace.localeCompare(b.namespace))
}

/** Rule groups for one namespace. The ruler API answers a single-key map. */
export async function getRules(namespace: string): Promise<CreateRuleRequest> {
  const res = await monitoringFetch(`/prometheus/config/v1/rules/${encodeURIComponent(namespace)}`)
  const data = (await res.json()) as Record<string, RuleGroup[]>
  return { name: namespace, groups: data[namespace] ?? [] }
}

/** Create or replace a namespace's rule groups. The ruler expects a bare groups array. */
export async function putRules(namespace: string, req: CreateRuleRequest): Promise<void> {
  await monitoringFetch(`/prometheus/config/v1/rules/${encodeURIComponent(namespace)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req.groups ?? []),
  })
}

export async function deleteRules(namespace: string): Promise<void> {
  await monitoringFetch(`/prometheus/config/v1/rules/${encodeURIComponent(namespace)}`, {
    method: "DELETE",
  })
}

// ── Alertmanager configuration ───────────────────────────

/**
 * Envelope returned by the tenant Alertmanager config API. The portal edits
 * only `alertmanager_config`; `template_files` is preserved across saves and
 * the linked/installed flags describe platform state the server keeps.
 */
export interface AlertmanagerConfigEnvelope {
  template_files?: Record<string, string>
  alertmanager_config: AlertmanagerConfig
  telegram_linked?: boolean
  slack_installed?: boolean
}

export interface TelegramConfig {
  // The bot itself is configured server-side, so there is no bot_token to
  // send or receive. Linked entries come back with a numeric chat_id.
  chat_id?: number | string
  disable_notifications?: boolean
  send_resolved?: boolean
}

/** Response from `POST /integrations/telegram/link`. */
export interface TelegramLink {
  code: string
  expires_at: string
  bot_username?: string
  deep_link?: string
}

export interface EmailConfig {
  to?: string
  require_tls?: boolean
  send_resolved?: boolean
}

/**
 * Slack destination as exposed by the monitoring API
 * (`slack_configs` in swagger/monitoring-v202612.yaml): only `channel` and
 * `send_resolved` are user-visible. The bot/app token is stored server-side
 * from the Slack OAuth installation and injected by the backend on the
 * distributor render, so no token/api_url field belongs here.
 */
export interface SlackConfig {
  channel?: string
  send_resolved?: boolean
}

export interface MSTeamsConfig {
  webhook_url?: string
  send_resolved?: boolean
}

export interface WebhookConfig {
  url?: string
  max_alerts?: number
  send_resolved?: boolean
}

export interface AlertmanagerRoute {
  receiver?: string
  group_by?: string[]
  group_wait?: string
  group_interval?: string
  repeat_interval?: string
  /** Standard Alertmanager label matcher strings, e.g. `severity="critical"`. Omitted/empty = match all. */
  matchers?: string[]
  /** When true, an alert matching this route continues to subsequent sibling routes. */
  continue?: boolean
  /** Deprecated equality matchers, preserved when present in served configs. */
  match?: Record<string, string>
  /** Deprecated regex matchers, preserved when present in served configs. */
  match_re?: Record<string, string>
  labels?: Record<string, string>
  mute_time_intervals?: string[]
  active_time_intervals?: string[]
  routes?: AlertmanagerRoute[]
}

export interface AlertmanagerReceiver {
  name?: string
  slack_configs?: SlackConfig[]
  telegram_configs?: TelegramConfig[]
  email_configs?: EmailConfig[]
  msteams_configs?: MSTeamsConfig[]
  webhook_configs?: WebhookConfig[]
}

export interface AlertmanagerConfig {
  route: AlertmanagerRoute
  receivers?: AlertmanagerReceiver[]
}

async function getAlertmanagerEnvelope(): Promise<AlertmanagerConfigEnvelope> {
  const res = await monitoringFetch(`/alertmanager/api/v1/alerts`)
  return (await res.json()) as AlertmanagerConfigEnvelope
}

/** The tenant's single Alertmanager configuration ("default"). */
export async function getAlertmanagerConfig(): Promise<AlertmanagerConfig> {
  const envelope = await getAlertmanagerEnvelope()
  return envelope.alertmanager_config
}

/**
 * Replace the tenant Alertmanager config. The endpoint replaces the whole
 * envelope, so the current `template_files` are read back and posted along
 * unchanged; platform state stays server-side.
 */
export async function putAlertmanagerConfig(config: AlertmanagerConfig): Promise<void> {
  const current = await getAlertmanagerEnvelope()
  await monitoringFetch(`/alertmanager/api/v1/alerts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      template_files: current.template_files ?? {},
      alertmanager_config: config,
    }),
  })
}

// ── Telegram linking ───────────────────────────────────────

/**
 * Mint a fresh linking code for this tenant. No body is sent: the tenant is
 * taken from the JWT server-side. Each call overwrites any pending code.
 * `bot_username`/`deep_link` are only present when the deployment has the
 * Telegram bot configured.
 */
export async function createTelegramLink(): Promise<TelegramLink> {
  const res = await monitoringFetch(`/integrations/telegram/link`, { method: "POST" })
  return (await res.json()) as TelegramLink
}

/** Whether this tenant has a Telegram chat linked for alerts. */
export async function getTelegramLinked(): Promise<boolean> {
  const envelope = await getAlertmanagerEnvelope()
  return envelope.telegram_linked === true
}

/** Response from `POST /integrations/telegram/unlink` (idempotent). */
export interface TelegramUnlinkResponse {
  telegram_linked: boolean
}

/**
 * Unlink this tenant's Telegram chat. No body is sent: the tenant is taken
 * from the JWT server-side. Clears the linked chat and any pending code;
 * safe to call when not linked. Callers should refetch status afterwards
 * rather than trusting this response alone.
 */
export async function createTelegramUnlink(): Promise<TelegramUnlinkResponse> {
  const res = await monitoringFetch(`/integrations/telegram/unlink`, { method: "POST" })
  return (await res.json()) as TelegramUnlinkResponse
}

// ── Slack linking ──────────────────────────────────────────

/** Response from `GET /integrations/slack/start?format=json`. */
export interface SlackConnectStart {
  url: string
  expires_at: string
}

/**
 * Start Slack OAuth onboarding for this tenant. No tenant/cluster params are
 * sent: the tenant is taken from the JWT server-side. `returnTo` is the Portal
 * page (Portal origin + `/alertconfig/default`) the browser returns to after
 * consent; the server validates it before creating any OAuth state. The
 * returned `url` is opened in a new tab by the caller. No Slack tokens ever
 * reach the Portal: the callback stores them server-side only.
 */
export async function startSlackConnect(returnTo: string): Promise<SlackConnectStart> {
  const search = new URLSearchParams({ format: "json", return_to: returnTo })
  const res = await monitoringFetch(`/integrations/slack/start?${search.toString()}`)
  return (await res.json()) as SlackConnectStart
}

/** Whether this tenant has Slack installed for alerts. */
export async function getSlackInstalled(): Promise<boolean> {
  const envelope = await getAlertmanagerEnvelope()
  return envelope.slack_installed === true
}

/** Response from `POST /integrations/slack/unlink` (idempotent). */
export interface SlackUnlinkResponse {
  slack_installed: boolean
}

/**
 * Unlink this tenant's Slack installation. No body is sent: the tenant is
 * taken from the JWT server-side. Idempotent; clears the stored Slack bot
 * token/channel server-side only and leaves user `slack_configs` in the
 * saved config untouched (the Portal draft removes its kubehub-slack-bot
 * receiver itself). Callers should refetch status afterwards rather than
 * trusting this response alone.
 */
export async function createSlackUnlink(): Promise<SlackUnlinkResponse> {
  const res = await monitoringFetch(`/integrations/slack/unlink`, { method: "POST" })
  return (await res.json()) as SlackUnlinkResponse
}
