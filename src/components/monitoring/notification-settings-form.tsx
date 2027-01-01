"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  useAlertmanagerConfig,
  useSaveAlertmanagerConfig,
  useSlackInstalled,
  useStartSlackConnect,
  useTelegramLinked,
  useUnlinkSlack,
  useUnlinkTelegram,
} from "@/hooks/use-monitoring"
import { TelegramLinkDialog } from "@/components/monitoring/telegram-link-dialog"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DEFAULT_ROUTE,
  RECEIVER_TYPES,
  SLACK_BOT_RECEIVER_NAME,
  emptyReceiver,
  ensureRouteReceiver,
  ensureSlackBotReceiver,
  formatGroupBy,
  getReceiverConfigs,
  normalizeConfig,
  parseGroupBy,
  receiverTypeLabel,
  receiverTypes,
  removeSlackBotReceiver,
  sanitizeConfig,
  uniqueReceiverName,
  unreachableReceivers,
  validateConfig,
  withReceiverConfigs,
  type ConfigErrors,
  type ReceiverType,
} from "@/lib/monitoring/alertmanager"
import type { AlertmanagerConfig, AlertmanagerReceiver, AlertmanagerRoute } from "@/lib/api/monitoring"
import { AlertTriangle, CheckCircle, Loader2, Plus, RotateCcw, Save, Trash2, X } from "lucide-react"
import { cn } from "@/lib/utils"

type Entry = Record<string, unknown>

// ── small form primitives ────────────────────────────────

function FieldError({ children }: { children?: string }) {
  if (!children) return null
  return <p className="mt-1 text-xs text-destructive">{children}</p>
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  error,
  hint,
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  type?: string
  error?: string
  hint?: string
  className?: string
}) {
  const id = useId()
  return (
    <div className={className}>
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        type={type}
        className="mt-1 h-8"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? <FieldError>{error}</FieldError> : hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function ToggleField({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex items-start gap-2">
      <Checkbox id={id} className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-normal">
          {label}
        </Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

// ── dedicated receiver layouts ───────────────────────────

type EntryProps = {
  value: Entry
  onChange: (next: Entry) => void
  errors: ConfigErrors
  errorBase: string
  /** Known Slack installation state, when the layout needs it to explain itself. */
  slackInstalled?: boolean
}

function MSTeamsLayout({ value, onChange, errors, errorBase }: EntryProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        className="sm:col-span-2"
        label="Webhook URL"
        type="url"
        placeholder="https://outlook.office.com/webhook/..."
        value={(value.webhook_url as string) ?? ""}
        onChange={(v) => onChange({ ...value, webhook_url: v })}
        error={errors[`${errorBase}.webhook_url`]}
      />
      <ToggleField
        label="Send resolved notifications"
        hint="Notify when an alert is no longer firing"
        checked={value.send_resolved === true}
        onChange={(v) => onChange({ ...value, send_resolved: v })}
      />
    </div>
  )
}

function TelegramLayout({ value, onChange, errors, errorBase }: EntryProps) {
  // Telegram is linked server-side from the Telegram section above; there is
  // no bot token or chat ID to enter here. An entry without a chat_id (for
  // example one added by hand) is not linked and cannot be saved.
  const linked = value.chat_id !== undefined && value.chat_id !== null && value.chat_id !== ""
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {linked
          ? "Alerts are sent to the connected private Telegram chat. Use the Telegram section above to connect or unlink."
          : "Not connected yet. Use the Telegram section above to connect your private Telegram chat."}
      </p>
      <FieldError>{errors[`${errorBase}.chat_id`]}</FieldError>
      <div className="grid gap-3 sm:grid-cols-2">
        <ToggleField
          label="Send resolved notifications"
          checked={value.send_resolved === true}
          onChange={(v) => onChange({ ...value, send_resolved: v })}
        />
        <ToggleField
          label="Disable notifications"
          hint="Keep the receiver configured but silent"
          checked={value.disable_notifications === true}
          onChange={(v) => onChange({ ...value, disable_notifications: v })}
        />
      </div>
    </div>
  )
}

function SlackLayout({ value, onChange, errors, errorBase, slackInstalled }: EntryProps) {
  // Slack is connected server-side from the Slack section above; there is
  // no bot token or app credential to enter here (the backend strips any
  // such fields and injects the installed token when rendering). The only
  // destination the user supplies is the channel. The auto-added
  // kubehub-slack-bot receiver starts with no channel, so it cannot save
  // until one is set here.
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {slackInstalled === false
          ? "Not connected yet. Use the Slack section above to connect your Slack workspace."
          : "Alerts are sent to this Slack channel using the connected workspace. The bot token is configured server-side, so there is no token to enter here."}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Channel"
          placeholder="#alerts"
          value={(value.channel as string) ?? ""}
          onChange={(v) => onChange({ ...value, channel: v })}
          error={errors[`${errorBase}.channel`]}
          hint="Channel the kubehub bot should post to; invite the bot to the channel if it is not a member yet"
        />
        <div className="flex items-end pb-1">
          <ToggleField
            label="Send resolved notifications"
            checked={value.send_resolved === true}
            onChange={(v) => onChange({ ...value, send_resolved: v })}
          />
        </div>
      </div>
    </div>
  )
}

function EmailLayout({ value, onChange, errors, errorBase }: EntryProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        label="Email address"
        type="email"
        placeholder="oncall@example.com"
        value={(value.to as string) ?? ""}
        onChange={(v) => onChange({ ...value, to: v })}
        error={errors[`${errorBase}.to`]}
      />
      <div className="flex flex-col justify-end gap-2 pb-1">
        <ToggleField
          label="Require TLS"
          hint="Reject delivery over plaintext SMTP"
          checked={value.require_tls === true}
          onChange={(v) => onChange({ ...value, require_tls: v })}
        />
        <ToggleField
          label="Send resolved notifications"
          checked={value.send_resolved === true}
          onChange={(v) => onChange({ ...value, send_resolved: v })}
        />
      </div>
    </div>
  )
}

function WebhookLayout({ value, onChange, errors, errorBase }: EntryProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField
        className="sm:col-span-2"
        label="URL"
        type="url"
        placeholder="https://example.com/hooks/alertmanager"
        value={(value.url as string) ?? ""}
        onChange={(v) => onChange({ ...value, url: v })}
        error={errors[`${errorBase}.url`]}
      />
      <TextField
        label="Max alerts"
        type="number"
        placeholder="0 (no limit)"
        value={value.max_alerts === undefined || value.max_alerts === null ? "" : String(value.max_alerts)}
        onChange={(v) => {
          const parsed = Number.parseInt(v, 10)
          onChange({ ...value, max_alerts: Number.isNaN(parsed) ? undefined : parsed })
        }}
        error={errors[`${errorBase}.max_alerts`]}
        hint="Maximum alerts sent per webhook call"
      />
      <div className="flex items-end pb-1">
        <ToggleField
          label="Send resolved notifications"
          checked={value.send_resolved === true}
          onChange={(v) => onChange({ ...value, send_resolved: v })}
        />
      </div>
    </div>
  )
}

const RECEIVER_LAYOUTS: Record<ReceiverType, (props: EntryProps) => React.ReactElement> = {
  msteams: MSTeamsLayout,
  telegram: TelegramLayout,
  slack: SlackLayout,
  email: EmailLayout,
  webhook: WebhookLayout,
}

const RECEIVER_ICONS: Record<ReceiverType, React.ReactNode> = {
  msteams: <Badge variant="info">Teams</Badge>,
  telegram: <Badge variant="info">Telegram</Badge>,
  slack: <Badge variant="info">Slack</Badge>,
  email: <Badge variant="info">Email</Badge>,
  webhook: <Badge variant="info">Webhook</Badge>,
}

// ── receiver card ────────────────────────────────────────

function ReceiverCard({
  receiver,
  index,
  errors,
  onChange,
  onRemove,
  slackInstalled,
}: {
  receiver: AlertmanagerReceiver
  index: number
  errors: ConfigErrors
  onChange: (next: AlertmanagerReceiver) => void
  onRemove: () => void
  slackInstalled?: boolean
}) {
  const types = receiverTypes(receiver)
  const receiverError = errors[`receivers.${index}.name`]

  const patchType = (type: ReceiverType, configs: Entry[]) => {
    onChange(withReceiverConfigs(receiver, type, configs))
  }

  return (
    <div className="rounded-md border">
      <div className="flex items-start gap-3 border-b bg-muted/40 px-3 py-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <Input
              className="h-8 max-w-xs"
              placeholder="receiver name"
              value={receiver.name ?? ""}
              onChange={(e) => onChange({ ...receiver, name: e.target.value })}
            />
            <Badge variant="secondary">{types.length ? types.map(receiverTypeLabel).join(", ") : "unset"}</Badge>
          </div>
          <FieldError>{receiverError ?? errors[`receivers.${index}.type`]}</FieldError>
        </div>
        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={onRemove} title="Remove receiver">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="space-y-4 p-3">
        {types.length === 0 ? (
          <p className="text-sm text-muted-foreground">No receiver type selected yet.</p>
        ) : null}

        {types.map((type) => {
          const Layout = RECEIVER_LAYOUTS[type]
          const configs = getReceiverConfigs<Entry>(receiver, type)
          return (
            <div key={type} className="space-y-3">
              <div className="flex items-center gap-2">
                {RECEIVER_ICONS[type]}
                <span className="text-sm font-medium">{receiverTypeLabel(type)}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-7 text-xs"
                  onClick={() => patchType(type, [...configs, {}])}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              </div>
              {configs.map((entry, entryIndex) => (
                <div key={entryIndex} className="relative rounded-md border bg-background p-3">
                  {configs.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="absolute right-1 top-1 h-6 w-6 text-muted-foreground"
                      title="Remove"
                      onClick={() => patchType(type, configs.filter((_, i) => i !== entryIndex))}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  <Layout
                    value={entry}
                    onChange={(next) => patchType(type, configs.map((c, i) => (i === entryIndex ? next : c)))}
                    errors={errors}
                    errorBase={`receivers.${index}.${type}.${entryIndex}`}
                    slackInstalled={slackInstalled}
                  />
                </div>
              ))}
            </div>
          )
        })}

        {types.length > 0 ? (
          <AddReceiverTypeMenu
            existing={types}
            onAdd={(type) => patchType(type, [...getReceiverConfigs<Entry>(receiver, type), {}])}
          />
        ) : null}
      </div>
    </div>
  )
}

function ChildPolicyCard({
  policy,
  index,
  receiverOptions,
  errors,
  onChange,
  onRemove,
}: {
  policy: AlertmanagerRoute
  index: number
  receiverOptions: string[]
  errors: ConfigErrors
  onChange: (next: AlertmanagerRoute) => void
  onRemove: () => void
}) {
  const matchers = policy.matchers ?? []
  const preserved: string[] = []
  if (policy.match && Object.keys(policy.match).length > 0) {
    preserved.push(`match ${JSON.stringify(policy.match)}`)
  }
  if (policy.match_re && Object.keys(policy.match_re).length > 0) {
    preserved.push(`match_re ${JSON.stringify(policy.match_re)}`)
  }
  const timing = [
    policy.group_by?.length ? `group_by=${policy.group_by.join(",")}` : null,
    policy.group_wait ? `group_wait=${policy.group_wait}` : null,
    policy.group_interval ? `group_interval=${policy.group_interval}` : null,
    policy.repeat_interval ? `repeat_interval=${policy.repeat_interval}` : null,
  ].filter(Boolean)
  if (timing.length > 0) preserved.push(timing.join(", "))
  if ((policy.routes?.length ?? 0) > 0) {
    preserved.push(`${policy.routes?.length} nested child polic${policy.routes?.length === 1 ? "y" : "ies"}`)
  }

  const setMatchers = (next: string[]) => onChange({ ...policy, matchers: next })

  return (
    <div className="rounded-md border">
      <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2">
        <span className="text-sm font-medium">Policy {index + 1}</span>
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto h-8 w-8 text-muted-foreground"
          onClick={onRemove}
          title="Remove policy"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="space-y-3 p-3">
        <div>
          <Label className="text-xs text-muted-foreground">Receiver</Label>
          <Select
            value={policy.receiver?.trim() ?? ""}
            onValueChange={(v) => onChange({ ...policy, receiver: v })}
          >
            <SelectTrigger className="mt-1 h-8 max-w-xs">
              <SelectValue placeholder="Select receiver" />
            </SelectTrigger>
            <SelectContent>
              {receiverOptions.map((name, i) => (
                <SelectItem key={i} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError>{errors[`route.routes.${index}.receiver`]}</FieldError>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            Matchers: one per row, for example <code>severity=&quot;critical&quot;</code>. No matchers means
            this policy matches all alerts.
          </p>
          {matchers.map((matcher, matcherIndex) => (
            <div key={matcherIndex} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <TextField
                  label={`Matcher ${matcherIndex + 1}`}
                  placeholder='severity="critical"'
                  value={matcher}
                  onChange={(v) => setMatchers(matchers.map((m, i) => (i === matcherIndex ? v : m)))}
                  error={errors[`route.routes.${index}.matchers.${matcherIndex}`]}
                />
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="mt-4 h-8 w-8 text-muted-foreground"
                title="Remove matcher"
                onClick={() => setMatchers(matchers.filter((_, i) => i !== matcherIndex))}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          <FieldError>{errors[`route.routes.${index}.matchers`]}</FieldError>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setMatchers([...matchers, ""])}>
            <Plus className="h-3.5 w-3.5" />
            Add matcher
          </Button>
        </div>

        <ToggleField
          label="Continue matching subsequent policies"
          hint="Keep checking later policies after this one matches, so an alert can go to more than one receiver"
          checked={policy.continue === true}
          onChange={(v) => onChange({ ...policy, continue: v })}
        />

        {preserved.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Preserved from the served config (not editable here): {preserved.join("; ")}
          </p>
        )}
      </div>
    </div>
  )
}

function AddReceiverTypeMenu({
  existing,
  onAdd,
}: {
  existing: ReceiverType[]
  onAdd: (type: ReceiverType) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
      <span className="text-xs text-muted-foreground">Also notify via</span>
      {RECEIVER_TYPES.filter((t) => t.id !== "telegram" && !existing.includes(t.id)).map((t) => (
        <Button key={t.id} variant="outline" size="sm" className="h-7 text-xs" onClick={() => onAdd(t.id)}>
          <Plus className="h-3.5 w-3.5" />
          {t.label}
        </Button>
      ))}
      {RECEIVER_TYPES.filter((t) => t.id !== "telegram").every((t) => existing.includes(t.id)) && (
        <span className="text-xs text-muted-foreground">All receiver types are configured.</span>
      )}
    </div>
  )
}

// ── Slack landing ────────────────────────────────────────

/** Friendly copy for each Slack OAuth callback error code (`?slack=error=<code>`). */
const SLACK_CONNECT_ERROR_MESSAGES: Record<string, string> = {
  denied:
    "Slack connection was cancelled — consent was declined in Slack. You can try connecting again when you are ready.",
  missing_code:
    "Slack did not return an authorization code, so the connection was not completed. Please try connecting again.",
  exchange_failed:
    "Slack could not finish the connection because the authorization exchange failed. Please try connecting again.",
  store_failed:
    "Slack authorized the app, but the connection could not be saved. Please try connecting again.",
}

export function slackConnectErrorMessage(code: string): string {
  return SLACK_CONNECT_ERROR_MESSAGES[code] ?? "Slack connection failed. Please try connecting again."
}

type SlackLandingBanner = { kind: "success" } | { kind: "error"; code: string }

/**
 * Parse the Slack OAuth landing flag: `?slack=connected` on success or
 * `?slack=error=<code>` on failure (the `error` param form is also accepted).
 */
function parseSlackLanding(slack: string | null, errorParam: string | null): SlackLandingBanner | null {
  if (!slack) return null
  if (slack === "connected") return { kind: "success" }
  if (slack.startsWith("error=")) return { kind: "error", code: slack.slice("error=".length) }
  if (slack === "error") return { kind: "error", code: errorParam ?? "" }
  return null
}

function SlackLandingBannerView({
  banner,
  onDismiss,
}: {
  banner: SlackLandingBanner
  onDismiss: () => void
}) {
  const isSuccess = banner.kind === "success"
  return (
    <div
      role={isSuccess ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
        isSuccess
          ? "border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400"
          : "border-destructive/50 bg-destructive/10 text-destructive",
      )}
    >
      {isSuccess ? (
        <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <p className="min-w-0 flex-1">
        {isSuccess
          ? "Slack connected. Alerts can now be sent to your Slack workspace."
          : slackConnectErrorMessage(banner.code)}
      </p>
      <Button
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0"
        onClick={onDismiss}
        aria-label="Dismiss Slack message"
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  )
}

// ── form ─────────────────────────────────────────────────

export function NotificationSettingsForm() {
  const query = useAlertmanagerConfig()
  // The editor seeds its draft once (keyed remount below), so the Slack
  // installation state is read here, before the editor mounts, and passed
  // in: a linked workspace gets its kubehub-slack-bot receiver in the
  // initial draft rather than via an effect pushing data into state.
  const slackInstalledQuery = useSlackInstalled({ enabled: true })
  const slackInstalled = slackInstalledQuery.isLoading ? undefined : slackInstalledQuery.data === true
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  // Slack OAuth lands back here with ?slack=connected or ?slack=error=<code>.
  // Read the landing flag once on mount (later param changes are only the
  // strip below); the banner lives in this wrapper (not the keyed editor) so
  // it survives the refetch-driven remount of the editor.
  const [slackBanner, setSlackBanner] = useState<SlackLandingBanner | null>(() =>
    parseSlackLanding(searchParams.get("slack"), searchParams.get("error")),
  )
  const slackHandled = useRef(slackBanner !== null)
  const slackStripped = useRef(false)
  const slackRefetched = useRef(false)
  // Set when Slack is unlinked in this session. The unlink hook refetches
  // the alertconfig, which remounts the editor (keyed below); the backend
  // leaves saved user slack_configs untouched, so without this flag the
  // remount would resurrect a saved kubehub-slack-bot receiver in the
  // draft. While set (and Slack is now uninstalled) the editor seeds
  // without that receiver. It is wrapper state, so it survives the
  // remount; a fresh page load starts unset again.
  const [stripSlackBotAtSeed, setStripSlackBotAtSeed] = useState(false)

  // Strip the landing flag so a refresh does not show the banner again.
  useEffect(() => {
    if (!slackHandled.current || slackStripped.current) return
    slackStripped.current = true
    const next = new URLSearchParams(searchParams.toString())
    next.delete("slack")
    if (searchParams.get("slack") === "error") next.delete("error")
    const qs = next.toString()
    router.replace(`${pathname ?? "/alertconfig/default"}${qs ? `?${qs}` : ""}`, { scroll: false })
  }, [pathname, router, searchParams])

  // Refetch once the initial fetch has settled (invalidating mid-fetch would
  // be deduped against it) so slack_installed reflects the OAuth outcome even
  // when landing via in-app navigation with a warm cache.
  useEffect(() => {
    if (!slackHandled.current || slackRefetched.current || query.isFetching) return
    slackRefetched.current = true
    void query.refetch()
    void queryClient.invalidateQueries({ queryKey: ["monitoring", "slack-installed"] })
  }, [query, queryClient])

  const banner = slackBanner ? (
    <SlackLandingBannerView banner={slackBanner} onDismiss={() => setSlackBanner(null)} />
  ) : null

  if (query.isLoading) {
    return (
      <div className="space-y-6">
        {banner}
        <div className="flex items-center justify-center rounded-md border py-16">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      </div>
    )
  }

  if (query.isError || !query.data) {
    return (
      <div className="space-y-6">
        {banner}
        <div className="rounded-md border border-destructive/50 p-4 text-sm text-destructive">
          Failed to load notification settings: {query.error?.message ?? "no data"}
        </div>
      </div>
    )
  }

  // Keyed on the fetched version so a refetch (including the one after a save)
  // resets the draft instead of needing an effect to push data into state.
  // The settled Slack state is part of the key so the one remount after it
  // resolves seeds the draft with (or without) kubehub-slack-bot; a later
  // refetch returning the same state does not remount again.
  return (
    <div className="space-y-6">
      {banner}
      <ConfigEditor
        key={`${query.dataUpdatedAt}:${String(slackInstalled)}`}
        initial={query.data}
        initialSlackInstalled={slackInstalled}
        initialStripSlackBot={stripSlackBotAtSeed}
        onSlackUnlinked={() => setStripSlackBotAtSeed(true)}
        onSaved={query.refetch}
      />
    </div>
  )
}

function ConfigEditor({
  initial,
  initialSlackInstalled,
  initialStripSlackBot,
  onSlackUnlinked,
  onSaved,
}: {
  initial: AlertmanagerConfig
  /**
   * Slack installation state when this editor instance was seeded (the
   * wrapper keys remounts on it). When true, the draft starts with the
   * kubehub-slack-bot receiver ensured exactly once: an empty Slack entry
   * the user completes with a channel, while the backend injects the bot
   * token server-side on save/render — no secret ever enters the draft.
   * Removing it in this session is respected; a fresh page load re-adds
   * it, since there is no persisted "dismissed" flag. Until the user
   * edits (sets the channel), the draft is not marked dirty.
   */
  initialSlackInstalled?: boolean
  /**
   * Slack was just unlinked in this session (wrapper state, survives the
   * refetch remount). When Slack is now uninstalled, a saved
   * kubehub-slack-bot receiver in the fetched config is stripped from
   * the seeded draft and the draft starts dirty, so Save persists the
   * removal; if the receiver only ever existed as unsaved draft state,
   * nothing is stripped at seed and there is nothing to persist.
   */
  initialStripSlackBot?: boolean
  onSlackUnlinked?: () => void
  onSaved: () => void
}) {
  const save = useSaveAlertmanagerConfig()
  const [draft, setDraft] = useState<AlertmanagerConfig>(() => {
    const base = normalizeConfig(initial)
    if (initialSlackInstalled) return ensureRouteReceiver(ensureSlackBotReceiver(base))
    if (initialStripSlackBot) return ensureRouteReceiver(removeSlackBotReceiver(base))
    return base
  })
  const [errors, setErrors] = useState<ConfigErrors>({})
  // Dirty at seed when seeding changed saved state: a saved
  // kubehub-slack-bot carrying telegram_configs (the backend-injected
  // phantom normalizeConfig strips) or a receiver removed at seed after
  // Slack unlink. Save then persists the cleanup/removal; a merely
  // ensured new kubehub-slack-bot receiver does not dirty the draft.
  const [dirty, setDirty] = useState(
    () =>
      (initial.receivers ?? []).some(
        (r) =>
          r.name?.trim() === SLACK_BOT_RECEIVER_NAME &&
          ((r.telegram_configs?.length ?? 0) > 0 ||
            (initialStripSlackBot === true && initialSlackInstalled !== true)),
      ),
  )
  const [message, setMessage] = useState<string | null>(null)
  const [newType, setNewType] = useState<ReceiverType>("msteams")
  const telegramLinkedQuery = useTelegramLinked({ enabled: true, refetchInterval: false })
  const telegramLinked = telegramLinkedQuery.data === true
  const unlinkTelegram = useUnlinkTelegram()
  const [linkDialogOpen, setLinkDialogOpen] = useState(false)
  const [unlinkDialogOpen, setUnlinkDialogOpen] = useState(false)
  const slackInstalledQuery = useSlackInstalled({ enabled: true })
  const slackInstalled = slackInstalledQuery.data === true
  const startSlackConnect = useStartSlackConnect()
  const [slackConnectError, setSlackConnectError] = useState<string | null>(null)
  const unlinkSlack = useUnlinkSlack()
  const [slackUnlinkDialogOpen, setSlackUnlinkDialogOpen] = useState(false)

  const handleConnectSlack = () => {
    setSlackConnectError(null)
    const returnTo = `${window.location.origin}/alertconfig/default`
    startSlackConnect.mutate(returnTo, {
      onSuccess: (start) => {
        const opened = window.open(start.url, "_blank", "noopener,noreferrer")
        if (!opened) {
          setSlackConnectError(
            "Could not open the Slack authorization window. Please allow pop-ups for this site, then try again.",
          )
        }
      },
      onError: () => {
        setSlackConnectError("Couldn't start Slack connection. Please try again.")
      },
    })
  }

  const update = useCallback((mutate: (current: AlertmanagerConfig) => AlertmanagerConfig) => {
    // Keep the root route pointing at an existing receiver after every
    // edit: a sole receiver becomes the root, and a dangling/missing
    // root in multi-receiver mode falls back to the first receiver.
    setDraft((current) => ensureRouteReceiver(mutate(current)))
    setDirty(true)
    setMessage(null)
  }, [])

  const setRoute = useCallback(
    (patch: Partial<AlertmanagerRoute>) => update((c) => ({ ...c, route: { ...c.route, ...patch } })),
    [update],
  )

  const handleUnlinkSlack = () => {
    unlinkSlack.mutate(undefined, {
      onSuccess: () => {
        setSlackUnlinkDialogOpen(false)
        setErrors({})
        // The kubehub-slack-bot receiver only exists because Slack was
        // linked, so it leaves the draft now (root route repointed by
        // update). Other receivers, including manually added Slack
        // receivers under other names, stay and explain themselves via
        // the not-connected Slack layout/validation until removed or
        // Slack is re-linked. Marking the wrapper also strips a saved
        // kubehub-slack-bot when the hook's alertconfig refetch remounts
        // this editor, since the backend leaves user slack_configs
        // untouched; Save then persists the removal.
        onSlackUnlinked?.()
        if ((draft.receivers ?? []).some((r) => r.name?.trim() === SLACK_BOT_RECEIVER_NAME)) {
          update((c) => removeSlackBotReceiver(c))
        }
      },
    })
  }

  const handleSave = () => {
    const config = sanitizeConfig(draft)
    const found = validateConfig(config, {
      // While the installed check is still in flight the state is
      // unknown (undefined); once settled, an uninstalled Slack entry
      // is rejected instead of saving an undeliverable receiver.
      slackInstalled: slackInstalledQuery.isLoading ? undefined : slackInstalled,
    })
    setErrors(found)
    if (Object.keys(found).length > 0) {
      setMessage("Fix the highlighted fields before saving")
      return
    }
    setMessage(null)
    save.mutate(
      { config },
      {
        onSuccess: () => {
          setDirty(false)
          setMessage("Configuration saved")
          onSaved()
        },
      },
    )
  }

  const handleRevert = () => {
    setErrors({})
    setMessage(null)
    onSaved()
  }

  // Routing is only meaningful with a choice to make: exactly one
  // receiver gets all alerts (root route is pointed at it on save), so
  // the advanced routing UI is hidden. Zero receivers also hides it —
  // there is nothing to route to yet. Receiver editing and add/remove
  // controls stay visible in every mode.
  const showRouting = (draft.receivers ?? []).length > 1
  // Non-blocking warning data: receivers no route points at receive
  // nothing, however they are configured. The sole receiver in
  // single-receiver mode is the auto-pointed root, never unreachable.
  const unreachable = unreachableReceivers(draft)

  const childRoutes = draft.route.routes ?? []
  const receiverOptions = (draft.receivers ?? []).map((r, i) => r.name?.trim() || `receiver-${i + 1}`)
  const updateChildRoute = (index: number, next: AlertmanagerRoute) =>
    update((c) => ({
      ...c,
      route: {
        ...c.route,
        routes: (c.route.routes ?? []).map((r, i) => (i === index ? next : r)),
      },
    }))
  const addChildRoute = () =>
    update((c) => {
      const fallback =
        c.route.receiver?.trim() ||
        (c.receivers ?? []).find((r) => r.name?.trim())?.name?.trim() ||
        ""
      return {
        ...c,
        route: { ...c.route, routes: [...(c.route.routes ?? []), { receiver: fallback }] },
      }
    })
  const removeChildRoute = (index: number) =>
    update((c) => ({
      ...c,
      route: {
        ...c.route,
        routes: (c.route.routes ?? []).filter((_, i) => i !== index),
      },
    }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">default</Badge>
        {dirty && <span className="text-xs text-yellow-600 dark:text-yellow-500">unsaved changes</span>}
        <div className="ml-auto flex items-center gap-2">
          {(save.isError || message) && (
            <span className={cn("text-xs", save.isError ? "text-destructive" : "text-muted-foreground")}>
              {save.isError ? (save.error instanceof Error ? save.error.message : "Save failed") : message}
            </span>
          )}
          <Button variant="outline" size="sm" onClick={handleRevert} disabled={save.isPending}>
            <RotateCcw className="h-3.5 w-3.5" />
            Revert
          </Button>
          <Button size="sm" onClick={handleSave} disabled={save.isPending || !dirty}>
            {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save
          </Button>
        </div>
      </div>

      <section className="space-y-3 rounded-md border p-4">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">Telegram</h3>
              {telegramLinkedQuery.isLoading ? (
                <Badge variant="outline">Checking…</Badge>
              ) : telegramLinked ? (
                <Badge variant="success">Connected</Badge>
              ) : (
                <Badge variant="secondary">Not connected</Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Connect your private Telegram chat to receive alerts there. Group chats aren&apos;t
              supported — the bot confirms in your private chat once connected.
              {telegramLinked &&
                " You can also send /stop to the bot in Telegram anytime to stop alerts immediately."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {telegramLinked ? (
              <Button variant="outline" size="sm" onClick={() => setUnlinkDialogOpen(true)}>
                Unlink
              </Button>
            ) : (
              <Button size="sm" onClick={() => setLinkDialogOpen(true)} disabled={telegramLinkedQuery.isLoading}>
                Connect Telegram
              </Button>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-md border p-4">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">Slack</h3>
              {slackInstalledQuery.isLoading ? (
                <Badge variant="outline">Checking…</Badge>
              ) : slackInstalled ? (
                <Badge variant="success">Connected</Badge>
              ) : (
                <Badge variant="secondary">Not connected</Badge>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {slackInstalled
                ? "Slack is connected for this workspace, and alerts can be sent there. A kubehub-slack-bot receiver is added below — set its channel to finish."
                : "Connect your Slack workspace to receive alerts there. You will approve access in Slack, then return here automatically."}
            </p>
            {slackConnectError && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {slackConnectError}
              </p>
            )}
          </div>
          {slackInstalled ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setSlackUnlinkDialogOpen(true)}>
                Unlink Slack
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={handleConnectSlack}
                disabled={slackInstalledQuery.isLoading || startSlackConnect.isPending}
              >
                {startSlackConnect.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Connect Slack
              </Button>
            </div>
          )}
        </div>
      </section>

      {showRouting && (
      <section className="space-y-3 rounded-md border p-4">
        <div>
          <h3 className="text-sm font-semibold">Route</h3>
          <p className="text-xs text-muted-foreground">How alerts are grouped and which receiver unmatched alerts are sent to</p>
        </div>
        {unreachable.length > 0 && (
          <p
            role="alert"
            className="rounded-md border border-yellow-500/40 bg-yellow-500/10 px-3 py-2 text-sm text-yellow-700 dark:text-yellow-400"
          >
            {unreachable.map((r) => r.name?.trim()).join(", ")} will not receive alerts because no route points to{" "}
            {unreachable.length === 1 ? "it" : "them"}. Alerts go to the root receiver (
            {draft.route.receiver?.trim() || "none set"}) unless a child route matches.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label className="text-xs text-muted-foreground">Receiver</Label>
            <Select
              value={draft.route.receiver ?? ""}
              onValueChange={(v) => setRoute({ receiver: v })}
            >
              <SelectTrigger className="mt-1 h-8">
                <SelectValue placeholder="No receiver" />
              </SelectTrigger>
              <SelectContent>
                {(draft.receivers ?? []).map((r, i) => (
                  <SelectItem key={i} value={r.name?.trim() || `receiver-${i + 1}`}>
                    {r.name?.trim() || `receiver-${i + 1}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError>{errors["route.receiver"]}</FieldError>
          </div>
          <TextField
            label="Group by"
            placeholder="alertname, cluster"
            value={formatGroupBy(draft.route.group_by)}
            onChange={(v) => setRoute({ group_by: parseGroupBy(v) })}
            hint="Comma separated labels alerts are grouped by"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["group_wait", "Group wait", DEFAULT_ROUTE.group_wait],
              ["group_interval", "Group interval", DEFAULT_ROUTE.group_interval],
              ["repeat_interval", "Repeat interval", DEFAULT_ROUTE.repeat_interval],
            ] as const
          ).map(([field, label, placeholder]) => (
            <TextField
              key={field}
              label={label}
              placeholder={placeholder}
              value={draft.route[field] ?? ""}
              onChange={(v) => setRoute({ [field]: v })}
              error={errors[`route.${field}`]}
            />
          ))}
        </div>

        <div className="space-y-3 border-t pt-3">
          <div>
            <h4 className="text-sm font-semibold">Child policies</h4>
            <p className="text-xs text-muted-foreground">
              Policies are checked in order. The first matching policy handles the alert unless
              Continue matching subsequent policies is on for it. If no policy matches, the alert
              goes to the root receiver ({draft.route.receiver?.trim() || "none set"}). A policy
              with no matchers matches all alerts, so it handles every alert itself unless
              Continue lets later policies handle it too. Child policies inherit the root
              grouping and timing above.
            </p>
          </div>
          {childRoutes.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No child policies. Every alert goes to the root receiver.
            </p>
          ) : (
            <div className="space-y-3">
              {childRoutes.map((child, index) => (
                <ChildPolicyCard
                  key={index}
                  policy={child}
                  index={index}
                  receiverOptions={receiverOptions}
                  errors={errors}
                  onChange={(next) => updateChildRoute(index, next)}
                  onRemove={() => removeChildRoute(index)}
                />
              ))}
            </div>
          )}
          <Button variant="outline" size="sm" onClick={addChildRoute}>
            <Plus className="h-3.5 w-3.5" />
            Add policy
          </Button>
        </div>
      </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <h3 className="text-sm font-semibold">Receivers</h3>
            <p className="text-xs text-muted-foreground">Destinations that routes can send alerts to</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Select value={newType} onValueChange={(v) => setNewType(v as ReceiverType)}>
              <SelectTrigger className="h-8 w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RECEIVER_TYPES.filter((t) => t.id !== "telegram").map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              onClick={() =>
                update((c) => {
                  const receivers = c.receivers ?? []
                  return {
                    ...c,
                    receivers: [...receivers, emptyReceiver(newType, uniqueReceiverName(receivers))],
                  }
                })
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Add receiver
            </Button>
          </div>
        </div>
        <FieldError>{errors.receivers}</FieldError>

        {(draft.receivers ?? []).length === 0 ? (
          <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
            No receivers yet. Add one to start receiving notifications.
          </div>
        ) : (
          <div className="space-y-3">
            {(draft.receivers ?? []).map((receiver, index) => (
              <ReceiverCard
                key={index}
                receiver={receiver}
                index={index}
                errors={errors}
                slackInstalled={slackInstalledQuery.isLoading ? undefined : slackInstalled}
                onChange={(next) =>
                  update((c) => ({
                    ...c,
                    receivers: (c.receivers ?? []).map((r, i) => (i === index ? next : r)),
                  }))
                }
                onRemove={() =>
                  update((c) => ({
                    ...c,
                    receivers: (c.receivers ?? []).filter((_, i) => i !== index),
                  }))
                }
              />
            ))}
          </div>
        )}
      </section>

      <TelegramLinkDialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen} />

      <Dialog open={unlinkDialogOpen} onOpenChange={(next) => !unlinkTelegram.isPending && setUnlinkDialogOpen(next)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Stop sending alerts to this Telegram chat?</DialogTitle>
            <DialogDescription>
              This unlinks your private Telegram chat from alerts. You can connect Telegram again at
              any time. You can also send /stop to the bot in Telegram anytime to stop alerts
              immediately.
            </DialogDescription>
          </DialogHeader>
          {unlinkTelegram.isError && (
            <p className="text-sm text-destructive">Couldn&apos;t unlink Telegram. Please try again.</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setUnlinkDialogOpen(false)} disabled={unlinkTelegram.isPending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                unlinkTelegram.mutate(undefined, {
                  onSuccess: () => setUnlinkDialogOpen(false),
                })
              }
              disabled={unlinkTelegram.isPending}
            >
              {unlinkTelegram.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Unlink
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={slackUnlinkDialogOpen} onOpenChange={(next) => !unlinkSlack.isPending && setSlackUnlinkDialogOpen(next)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Disconnect Slack from this workspace?</DialogTitle>
            <DialogDescription>
              This unlinks your Slack workspace from alerts. Alerts will stop going to Slack, and
              the kubehub-slack-bot receiver will be removed from the draft below. You can connect
              Slack again at any time.
            </DialogDescription>
          </DialogHeader>
          {unlinkSlack.isError && (
            <p className="text-sm text-destructive">Couldn&apos;t unlink Slack. Please try again.</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSlackUnlinkDialogOpen(false)} disabled={unlinkSlack.isPending}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleUnlinkSlack} disabled={unlinkSlack.isPending}>
              {unlinkSlack.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Unlink
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
