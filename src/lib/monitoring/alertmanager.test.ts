import { describe, expect, it } from "vitest"
import {
  SLACK_BOT_RECEIVER_NAME,
  emptyReceiver,
  ensureRouteReceiver,
  ensureSlackBotReceiver,
  getReceiverConfigs,
  isValidMatcher,
  normalizeConfig,
  parseGroupBy,
  receiverTypes,
  removeSlackBotReceiver,
  routeReceiverNames,
  sanitizeConfig,
  stripTelegramFromSlackBotReceiver,
  unreachableReceivers,
  uniqueReceiverName,
  validateConfig,
  withReceiverConfigs,
} from "@/lib/monitoring/alertmanager"
import type { AlertmanagerConfig } from "@/lib/api/monitoring"

const baseConfig = (): AlertmanagerConfig => ({
  route: { receiver: "teams", group_by: ["alertname"], group_wait: "30s" },
  receivers: [
    {
      name: "teams",
      msteams_configs: [{ webhook_url: "https://outlook.office.com/webhook/abc", send_resolved: true }],
    },
  ],
})

describe("receiverTypes", () => {
  it("lists the configured types in declaration order", () => {
    const receiver = withReceiverConfigs(withReceiverConfigs({ name: "r" }, "webhook", [{}]), "telegram", [{}])
    expect(receiverTypes(receiver)).toEqual(["telegram", "webhook"])
  })

  it("includes slack", () => {
    const receiver = withReceiverConfigs({ name: "r" }, "slack", [{ channel: "#alerts" }])
    expect(receiverTypes(receiver)).toEqual(["slack"])
    expect(getReceiverConfigs(receiver, "slack")).toEqual([{ channel: "#alerts" }])
  })

  it("is empty for an untyped receiver", () => {
    expect(receiverTypes({ name: "r" })).toEqual([])
  })
})

describe("emptyReceiver", () => {
  it("creates a single empty config of the requested type", () => {
    const receiver = emptyReceiver("telegram", "t")
    expect(receiver.name).toBe("t")
    expect(getReceiverConfigs(receiver, "telegram")).toEqual([{}])
    expect(receiverTypes(receiver)).toEqual(["telegram"])
  })

  it("creates an empty slack config with no credential fields", () => {
    const receiver = emptyReceiver("slack", SLACK_BOT_RECEIVER_NAME)
    expect(receiver.name).toBe("kubehub-slack-bot")
    expect(getReceiverConfigs(receiver, "slack")).toEqual([{}])
    expect(receiverTypes(receiver)).toEqual(["slack"])
  })
})

describe("ensureSlackBotReceiver", () => {
  it("appends kubehub-slack-bot with a single empty slack config", () => {
    const config = ensureSlackBotReceiver(baseConfig())
    expect(config.receivers?.map((r) => r.name)).toEqual(["teams", "kubehub-slack-bot"])
    expect(config.receivers?.[1].slack_configs).toEqual([{}])
  })

  it("adds it to an empty config", () => {
    const config = ensureSlackBotReceiver({ route: {}, receivers: [] })
    expect(config.receivers).toEqual([{ name: "kubehub-slack-bot", slack_configs: [{}] }])
  })

  it("is idempotent and never duplicates an existing kubehub-slack-bot", () => {
    const once = ensureSlackBotReceiver(baseConfig())
    const twice = ensureSlackBotReceiver(once)
    expect(twice).toBe(once)
    expect(twice.receivers?.filter((r) => r.name === "kubehub-slack-bot")).toHaveLength(1)
  })

  it("leaves an existing kubehub-slack-bot receiver exactly as configured", () => {
    const existing: AlertmanagerConfig = {
      route: { receiver: "kubehub-slack-bot" },
      receivers: [{ name: " kubehub-slack-bot ", slack_configs: [{ channel: "#ops" }] }],
    }
    expect(ensureSlackBotReceiver(existing)).toBe(existing)
  })

  it("adds a slack config in place to an existing kubehub-slack-bot with none, without duplicating the name", () => {
    const config = ensureSlackBotReceiver({
      route: {},
      receivers: [{ name: "kubehub-slack-bot", telegram_configs: [{ chat_id: 123 }] }],
    })
    expect(config.receivers).toEqual([
      { name: "kubehub-slack-bot", telegram_configs: [{ chat_id: 123 }], slack_configs: [{}] },
    ])
  })
})

describe("stripTelegramFromSlackBotReceiver", () => {
  const telegramBot = { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 123 }] }
  const customTelegram = { name: "custom", telegram_configs: [{ chat_id: 456 }] }

  it("removes telegram_configs only from kubehub-slack-bot, leaving telegram elsewhere unchanged", () => {
    const input: AlertmanagerConfig = {
      route: { receiver: "kubehub-slack-bot" },
      receivers: [
        telegramBot,
        { name: "kubehub-slack-bot", telegram_configs: [{ chat_id: 123 }], slack_configs: [{ channel: "#general" }] },
        customTelegram,
      ],
    }
    const cleaned = stripTelegramFromSlackBotReceiver(input)
    expect(cleaned.receivers?.[0]).toBe(telegramBot)
    expect(cleaned.receivers?.[1]).toEqual({
      name: "kubehub-slack-bot",
      slack_configs: [{ channel: "#general" }],
    })
    expect(receiverTypes(cleaned.receivers?.[1] ?? {})).toEqual(["slack"])
    expect(cleaned.receivers?.[2]).toBe(customTelegram)
  })

  it("returns the input unchanged when kubehub-slack-bot has no telegram_configs", () => {
    const input = ensureSlackBotReceiver(baseConfig())
    expect(stripTelegramFromSlackBotReceiver(input)).toBe(input)
  })

  it("normalizeConfig seeding cleans a saved bad kubehub-slack-bot and ensure then yields Slack-only", () => {
    const seeded = ensureSlackBotReceiver(
      normalizeConfig({
        route: { receiver: "kubehub-slack-bot" },
        receivers: [
          telegramBot,
          { name: "kubehub-slack-bot", telegram_configs: [{ chat_id: 123 }], slack_configs: [{ channel: "#general" }] },
        ],
      }),
    )
    const slackBot = seeded.receivers?.find((r) => r.name === "kubehub-slack-bot")
    expect(slackBot).toEqual({ name: "kubehub-slack-bot", slack_configs: [{ channel: "#general" }] })
    expect(receiverTypes(slackBot ?? {})).toEqual(["slack"])
    expect(seeded.receivers?.[0]).toEqual(telegramBot)
  })

  it("seeding a telegram-only kubehub-slack-bot yields a fresh Slack-only receiver, no clone of kubehub-telegram-bot", () => {
    const seeded = ensureSlackBotReceiver(
      normalizeConfig({
        route: { receiver: "kubehub-telegram-bot" },
        receivers: [telegramBot, { name: "kubehub-slack-bot", telegram_configs: [{ chat_id: 123 }] }],
      }),
    )
    expect(seeded.receivers?.map((r) => r.name)).toEqual(["kubehub-telegram-bot", "kubehub-slack-bot"])
    expect(seeded.receivers?.[1]).toEqual({ name: "kubehub-slack-bot", slack_configs: [{}] })
    expect(receiverTypes(seeded.receivers?.[1] ?? {})).toEqual(["slack"])
  })
})

describe("removeSlackBotReceiver", () => {
  it("removes only kubehub-slack-bot, keeping other (even slack) receivers", () => {
    const config = removeSlackBotReceiver({
      route: { receiver: "kubehub-slack-bot" },
      receivers: [
        { name: "teams", msteams_configs: [{ webhook_url: "https://x.io" }] },
        { name: "kubehub-slack-bot", slack_configs: [{ channel: "#ops" }] },
        { name: "custom-slack", slack_configs: [{ channel: "#other" }] },
      ],
    })
    expect(config.receivers?.map((r) => r.name)).toEqual(["teams", "custom-slack"])
  })

  it("returns the input unchanged when kubehub-slack-bot is absent", () => {
    const input = baseConfig()
    expect(removeSlackBotReceiver(input)).toBe(input)
  })

  it("leaves a sole kubehub-slack-bot config with no receivers", () => {
    const config = removeSlackBotReceiver({
      route: { receiver: "kubehub-slack-bot" },
      receivers: [{ name: "kubehub-slack-bot", slack_configs: [{}] }],
    })
    expect(config.receivers).toEqual([])
  })
})

describe("ensureRouteReceiver", () => {
  it("points the root at the sole receiver", () => {
    const config = ensureRouteReceiver({ route: { receiver: "gone" }, receivers: [{ name: "only" }] })
    expect(config.route.receiver).toBe("only")
  })

  it("fills an empty root at the sole receiver", () => {
    const config = ensureRouteReceiver({ route: {}, receivers: [{ name: "only" }] })
    expect(config.route.receiver).toBe("only")
  })

  it("falls back to the first receiver when the root dangles with several receivers", () => {
    const config = ensureRouteReceiver({
      route: { receiver: "gone" },
      receivers: [{ name: "first" }, { name: "second" }],
    })
    expect(config.route.receiver).toBe("first")
  })

  it("leaves a valid root alone with several receivers", () => {
    const config = ensureRouteReceiver({
      route: { receiver: "second" },
      receivers: [{ name: "first" }, { name: "second" }],
    })
    expect(config.route.receiver).toBe("second")
  })
})

describe("uniqueReceiverName", () => {
  it("does not collide with existing names", () => {
    expect(uniqueReceiverName([{ name: "receiver-2" }, { name: "receiver-3" }])).toBe("receiver-4")
  })
})

describe("normalizeConfig", () => {
  it("fills in route defaults", () => {
    const config = normalizeConfig({ route: {} })
    expect(config.route.group_interval).toBe("5m")
    expect(config.route.repeat_interval).toBe("4h")
  })

  it("repairs a route pointing at a deleted receiver", () => {
    const config = normalizeConfig({ route: { receiver: "gone" }, receivers: [{ name: "kept" }] })
    expect(config.route.receiver).toBe("kept")
  })

  it("leaves a valid route alone", () => {
    expect(normalizeConfig(baseConfig()).route.receiver).toBe("teams")
  })
})

describe("sanitizeConfig", () => {
  it("strips empty fields from receiver configs", () => {
    const config = sanitizeConfig({
      ...baseConfig(),
      receivers: [
        {
          name: "teams",
          msteams_configs: [{ webhook_url: "https://example.com/hook", send_resolved: false }],
        },
      ],
    })
    expect(config.receivers?.[0].msteams_configs).toEqual([
      { webhook_url: "https://example.com/hook", send_resolved: false },
    ])
  })

  it("keeps send_resolved false, which is a meaningful value", () => {
    const config = sanitizeConfig({
      ...baseConfig(),
      receivers: [{ name: "teams", msteams_configs: [{ webhook_url: "https://x.io", send_resolved: false }] }],
    })
    expect(config.receivers?.[0].msteams_configs?.[0].send_resolved).toBe(false)
  })

  it("drops receivers without any configured type", () => {
    const config = sanitizeConfig({
      ...baseConfig(),
      receivers: [...(baseConfig().receivers ?? []), { name: "empty" }],
    })
    expect(config.receivers?.map((r) => r.name)).toEqual(["teams"])
  })

  it("trims the receiver name", () => {
    const config = sanitizeConfig({
      ...baseConfig(),
      receivers: [
        { name: "  teams  ", msteams_configs: [{ webhook_url: "https://example.com/hook" }] },
      ],
    })
    expect(config.receivers?.[0].name).toBe("teams")
  })

  it("points an unset route at the sole receiver instead of leaving it unset", () => {
    const config = sanitizeConfig({ ...baseConfig(), route: { receiver: "   " } })
    expect(config.route.receiver).toBe("teams")
  })

  it("points a stale route at the sole surviving receiver", () => {
    const config = sanitizeConfig({ ...baseConfig(), route: { receiver: "gone" } })
    expect(config.route.receiver).toBe("teams")
    expect(validateConfig(config)).toEqual({})
  })

  it("keeps a valid route with several receivers and repairs a dangling one to the first", () => {
    const receivers = [
      { name: "first", webhook_configs: [{ url: "https://x.io" }] },
      { name: "second", webhook_configs: [{ url: "https://y.io" }] },
    ]
    expect(sanitizeConfig({ route: { receiver: "second" }, receivers }).route.receiver).toBe("second")
    expect(sanitizeConfig({ route: { receiver: "gone" }, receivers }).route.receiver).toBe("first")
    expect(sanitizeConfig({ route: {}, receivers }).route.receiver).toBe("first")
  })

  it("never sends phantom telegram_configs for kubehub-slack-bot, but keeps telegram on other receivers", () => {
    const config = sanitizeConfig({
      route: { receiver: "kubehub-slack-bot" },
      receivers: [
        { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 123 }] },
        {
          name: "kubehub-slack-bot",
          telegram_configs: [{ chat_id: 123 }],
          slack_configs: [{ channel: "#general" }],
        },
        { name: "custom", telegram_configs: [{ chat_id: 456 }] },
      ],
    })
    expect(config.receivers?.find((r) => r.name === "kubehub-slack-bot")).toEqual({
      name: "kubehub-slack-bot",
      slack_configs: [{ channel: "#general" }],
    })
    expect(config.receivers?.find((r) => r.name === "kubehub-telegram-bot")?.telegram_configs).toEqual([
      { chat_id: 123 },
    ])
    expect(config.receivers?.find((r) => r.name === "custom")?.telegram_configs).toEqual([{ chat_id: 456 }])
    expect(config.route.receiver).toBe("kubehub-slack-bot")
  })

  it("drops a kubehub-slack-bot left with no destinations after phantom telegram removal", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [
        { name: "kubehub-slack-bot", telegram_configs: [{ chat_id: 123 }] },
        { name: "mail", email_configs: [{ to: "oncall@example.com" }] },
      ],
    })
    expect(config.receivers?.map((r) => r.name)).toEqual(["mail"])
    expect(config.route.receiver).toBe("mail")
  })

  it("keeps only a slack channel and send_resolved, stripping every credential field", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [
        {
          name: "kubehub-slack-bot",
          slack_configs: [
            {
              channel: "#alerts",
              send_resolved: false,
              api_url: "https://hooks.slack.com/services/secret",
              app_token: "xoxb-secret",
            },
          ],
        },
      ],
    } as unknown as AlertmanagerConfig)
    expect(config.receivers?.[0].slack_configs).toEqual([{ channel: "#alerts", send_resolved: false }])
    expect(config.route.receiver).toBe("kubehub-slack-bot")
  })
})

describe("validateConfig", () => {
  it("accepts a valid config", () => {
    expect(validateConfig(sanitizeConfig(baseConfig()))).toEqual({})
  })

  it("requires at least one receiver", () => {
    expect(validateConfig({ route: {}, receivers: [] }).receivers).toBeTruthy()
  })

  it("requires a receiver name", () => {
    const config = sanitizeConfig({ ...baseConfig(), receivers: [{ name: "", msteams_configs: [{}] }] })
    expect(validateConfig(config)["receivers.0.name"]).toBeTruthy()
  })

  it("rejects duplicate receiver names", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [
        { name: "dup", msteams_configs: [{ webhook_url: "https://x.io" }] },
        { name: "dup", webhook_configs: [{ url: "https://y.io" }] },
      ],
    })
    expect(validateConfig(config)["receivers.1.name"]).toMatch(/unique/)
  })

  it("rejects a non url teams webhook", () => {
    const config = sanitizeConfig({ ...baseConfig(), receivers: [{ name: "t", msteams_configs: [{ webhook_url: "nope" }] }] })
    expect(validateConfig(config)["receivers.0.msteams.0.webhook_url"]).toBeTruthy()
  })

  it("rejects an empty telegram entry with no linked chat id and no bot token requirement", () => {
    const config = sanitizeConfig({ route: {}, receivers: [{ name: "t", telegram_configs: [{}] }] })
    const errors = validateConfig(config)
    expect(errors["receivers.0.telegram.0.chat_id"]).toMatch(/not connected — connect telegram/i)
    expect(errors["receivers.0.telegram.0.bot_token"]).toBeUndefined()
  })

  it("accepts a linked telegram config with a numeric chat id and no token", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "t", telegram_configs: [{ chat_id: -1001234 }] }],
    })
    expect(validateConfig(config)).toEqual({})
  })

  it("accepts a telegram config with a numeric string chat id", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "t", telegram_configs: [{ chat_id: "123456789" }] }],
    })
    expect(validateConfig(config)).toEqual({})
  })

  it("strips a telegram bot token when sanitizing", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "t", telegram_configs: [{ bot_token: "abc", chat_id: 123 }] }] as unknown as AlertmanagerConfig["receivers"],
    })
    expect(config.receivers?.[0].telegram_configs).toEqual([{ chat_id: 123 }])
  })

  it("accepts a slack config with a channel when slack is installed", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "kubehub-slack-bot", slack_configs: [{ channel: "#alerts" }] }],
    })
    expect(validateConfig(config, { slackInstalled: true })).toEqual({})
  })

  it("accepts a slack config with a channel when installation state is unknown", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "s", slack_configs: [{ channel: "#alerts" }] }],
    })
    expect(validateConfig(config)).toEqual({})
  })

  it("rejects a slack config when slack is not installed, even with a channel", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "s", slack_configs: [{ channel: "#alerts" }] }],
    })
    expect(validateConfig(config, { slackInstalled: false })["receivers.0.slack.0.channel"]).toMatch(
      /not connected/i,
    )
  })

  it("rejects an empty slack entry with no channel when slack is installed", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "kubehub-slack-bot", slack_configs: [{}] }],
    })
    // The auto-added receiver survives sanitizing (so it is shown for
    // configuration) but cannot save until a channel is set.
    expect(config.receivers).toEqual([{ name: "kubehub-slack-bot", slack_configs: [{}] }])
    expect(validateConfig(config, { slackInstalled: true })["receivers.0.slack.0.channel"]).toBeTruthy()
  })

  it("rejects a whitespace-only slack channel", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "s", slack_configs: [{ channel: "   " }] }],
    })
    expect(validateConfig(config, { slackInstalled: true })["receivers.0.slack.0.channel"]).toBeTruthy()
  })

  it("does not trap a single receiver with a stale route receiver", () => {
    const config = sanitizeConfig({
      route: { receiver: "gone" },
      receivers: [{ name: "only", webhook_configs: [{ url: "https://x.io" }] }],
    })
    expect(config.route.receiver).toBe("only")
    expect(validateConfig(config)).toEqual({})
    // Even unsanitized, a sole receiver is auto-pointed on save.
    expect(validateConfig({ route: { receiver: "gone" }, receivers: config.receivers })["route.receiver"]).toBeUndefined()
  })

  it("rejects an invalid email address", () => {
    const config = sanitizeConfig({ route: {}, receivers: [{ name: "e", email_configs: [{ to: "not-an-email" }] }] })
    expect(validateConfig(config)["receivers.0.email.0.to"]).toBeTruthy()
  })

  it("rejects a negative webhook max_alerts", () => {
    const config = sanitizeConfig({
      route: {},
      receivers: [{ name: "w", webhook_configs: [{ url: "https://x.io", max_alerts: -1 }] }],
    })
    expect(validateConfig(config)["receivers.0.webhook.0.max_alerts"]).toBeTruthy()
  })

  it("rejects malformed route durations", () => {
    const config = sanitizeConfig({ ...baseConfig(), route: { ...baseConfig().route, group_wait: "5 minutes" } })
    expect(validateConfig(config)["route.group_wait"]).toBeTruthy()
  })

  it("accepts compound durations", () => {
    const config = sanitizeConfig({ ...baseConfig(), route: { ...baseConfig().route, repeat_interval: "1h30m" } })
    expect(validateConfig(config)).toEqual({})
  })

  it("rejects a route pointing at a missing receiver when several receivers are present", () => {
    const config: AlertmanagerConfig = {
      route: { receiver: "ghost" },
      receivers: [
        { name: "teams", msteams_configs: [{ webhook_url: "https://x.io" }] },
        { name: "mail", email_configs: [{ to: "oncall@example.com" }] },
      ],
    }
    expect(validateConfig(config)["route.receiver"]).toBeTruthy()
  })
})

describe("unreachableReceivers", () => {
  const telegramBot = { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 8473039337 }] }
  const slackBot = { name: "kubehub-slack-bot", slack_configs: [{ channel: "#general", send_resolved: true }] }

  it("flags kubehub-telegram-bot when the root is kubehub-slack-bot and there are no child routes", () => {
    const unreachable = unreachableReceivers({
      route: {
        receiver: "kubehub-slack-bot",
        group_by: ["alertname"],
        group_wait: "30s",
        group_interval: "5m",
        repeat_interval: "4h",
      },
      receivers: [telegramBot, slackBot],
    })
    expect(unreachable.map((r) => r.name)).toEqual(["kubehub-telegram-bot"])
  })

  it("collects root and nested child route receiver names", () => {
    const route = {
      receiver: "kubehub-slack-bot",
      routes: [{ routes: [{ receiver: "kubehub-telegram-bot" }] }],
    }
    expect(routeReceiverNames(route)).toEqual(["kubehub-slack-bot", "kubehub-telegram-bot"])
    expect(unreachableReceivers({ route, receivers: [telegramBot, slackBot] })).toEqual([])
  })

  it("never flags a sole receiver", () => {
    expect(unreachableReceivers({ route: {}, receivers: [slackBot] })).toEqual([])
    expect(
      unreachableReceivers({ route: { receiver: "gone" }, receivers: [slackBot] }),
    ).toEqual([])
  })

  it("flags every named receiver when no route points anywhere", () => {
    const unreachable = unreachableReceivers({ route: {}, receivers: [telegramBot, slackBot] })
    expect(unreachable.map((r) => r.name)).toEqual(["kubehub-telegram-bot", "kubehub-slack-bot"])
  })
})

describe("child routes (continue/matchers)", () => {
  const bothConfig = (): AlertmanagerConfig => ({
    route: {
      receiver: "kubehub-slack-bot",
      group_by: ["alertname"],
      group_wait: "30s",
      group_interval: "5m",
      repeat_interval: "4h",
      routes: [
        {
          receiver: "kubehub-telegram-bot",
          matchers: [' severity="critical" '],
          continue: true,
          match: { team: "ops" },
          match_re: { alertname: ".*Down" },
          group_wait: "10s",
          routes: [{ receiver: "kubehub-slack-bot" }],
        },
        { receiver: "kubehub-slack-bot", matchers: [] },
      ],
    },
    receivers: [
      { name: "kubehub-telegram-bot", telegram_configs: [{ chat_id: 8473039337 }] },
      { name: "kubehub-slack-bot", slack_configs: [{ channel: "#general", send_resolved: true }] },
    ],
  })

  it("survive normalize+sanitize: continue, trimmed matchers, legacy and timing preserved, nothing forced into children", () => {
    const sanitized = sanitizeConfig(normalizeConfig(bothConfig()))
    expect(sanitized.route.routes).toEqual([
      {
        receiver: "kubehub-telegram-bot",
        matchers: ['severity="critical"'],
        continue: true,
        match: { team: "ops" },
        match_re: { alertname: ".*Down" },
        group_wait: "10s",
        routes: [{ receiver: "kubehub-slack-bot" }],
      },
      { receiver: "kubehub-slack-bot" },
    ])
    expect(sanitized.route.routes?.[0].group_interval).toBeUndefined()
    expect(sanitized.route.routes?.[0].repeat_interval).toBeUndefined()
    expect(validateConfig(sanitized, { slackInstalled: true })).toEqual({})
  })

  it("keeps matchers off the root route at normalize and sanitize, preserving child matchers", () => {
    const withRootMatchers: AlertmanagerConfig = {
      route: {
        receiver: "kubehub-slack-bot",
        matchers: ['severity="critical"'],
        match: { team: "ops" },
        match_re: { alertname: ".*Down" },
        routes: [
          { receiver: "kubehub-telegram-bot", matchers: ['severity="critical"'], continue: true },
        ],
      },
      receivers: bothConfig().receivers,
    }
    const normalized = normalizeConfig(withRootMatchers)
    expect(normalized.route.matchers).toBeUndefined()
    expect(normalized.route.match).toBeUndefined()
    expect(normalized.route.match_re).toBeUndefined()
    expect(normalized.route.routes?.[0].matchers).toEqual(['severity="critical"'])

    const sanitized = sanitizeConfig(withRootMatchers)
    expect(sanitized.route.matchers).toBeUndefined()
    expect(sanitized.route.match).toBeUndefined()
    expect(sanitized.route.match_re).toBeUndefined()
    expect(sanitized.route.routes?.[0]).toEqual({
      receiver: "kubehub-telegram-bot",
      matchers: ['severity="critical"'],
      continue: true,
    })
  })

  it("flags matchers on the raw root route in validation", () => {
    const errors = validateConfig(
      {
        route: {
          receiver: "kubehub-slack-bot",
          matchers: ['severity="critical"'],
          match: { team: "ops" },
        },
        receivers: bothConfig().receivers,
      },
      { slackInstalled: true },
    )
    expect(errors["route.matchers"]).toBeTruthy()
    expect(errors["route.match"]).toBeTruthy()
    // Empty root matchers/match are the match-all form, not an error.
    expect(
      validateConfig(
        { route: { receiver: "kubehub-slack-bot", matchers: [], match: {} }, receivers: bothConfig().receivers },
        { slackInstalled: true },
      ),
    ).toEqual({})
  })

  it("omits empty matchers instead of sending an empty list", () => {
    const sanitized = sanitizeConfig({
      route: { receiver: "a", routes: [{ receiver: "b", matchers: ["", "   "] }] },
      receivers: [
        { name: "a", webhook_configs: [{ url: "https://x.io" }] },
        { name: "b", webhook_configs: [{ url: "https://y.io" }] },
      ],
    })
    expect(sanitized.route.routes?.[0]).toEqual({ receiver: "b" })
  })

  it("rewrites served matcher objects to standard matcher strings at normalize", () => {
    const normalized = normalizeConfig({
      route: {
        receiver: "a",
        routes: [
          {
            receiver: "b",
            matchers: [
              { name: "severity", value: "critical", isRegex: false },
              { name: "service", value: "a|b", isRegex: true, isEqual: false },
            ] as unknown as string[],
          },
        ],
      },
      receivers: [],
    })
    expect(normalized.route.routes?.[0].matchers).toEqual([
      'severity="critical"',
      'service!~"a|b"',
    ])
    expect(sanitizeConfig(normalized).route.routes?.[0].matchers).toEqual([
      'severity="critical"',
      'service!~"a|b"',
    ])
  })

  it("validates isValidMatcher forms", () => {
    expect(isValidMatcher('severity="critical"')).toBe(true)
    expect(isValidMatcher('severity="critical" ')).toBe(true)
    expect(isValidMatcher('service=~"mysql|cassandra"')).toBe(true)
    expect(isValidMatcher("team!=ops")).toBe(true)
    expect(isValidMatcher("severity")).toBe(true)
    expect(isValidMatcher('team=""')).toBe(true)
    expect(isValidMatcher("")).toBe(false)
    expect(isValidMatcher("   ")).toBe(false)
    expect(isValidMatcher("severity=")).toBe(false)
    expect(isValidMatcher("not a matcher")).toBe(false)
    expect(isValidMatcher("=critical")).toBe(false)
    expect(isValidMatcher(42)).toBe(false)
  })

  it("rejects child policies with missing or nonexistent receivers and invalid matchers", () => {
    const errors = validateConfig(
      {
        route: {
          receiver: "kubehub-slack-bot",
          routes: [
            { receiver: "", matchers: ["not a matcher"] },
            { receiver: "ghost" },
          ],
        },
        receivers: bothConfig().receivers,
      },
      { slackInstalled: true },
    )
    expect(errors["route.routes.0.receiver"]).toBeTruthy()
    expect(errors["route.routes.0.matchers.0"]).toBeTruthy()
    expect(errors["route.routes.1.receiver"]).toBeTruthy()
  })

  it("rejects invalid child timing and allows duplicate policies", () => {
    const duplicate: AlertmanagerConfig = {
      route: {
        receiver: "kubehub-slack-bot",
        routes: [
          { receiver: "kubehub-telegram-bot", group_wait: "soon" },
          { receiver: "kubehub-telegram-bot", group_wait: "soon" },
        ],
      },
      receivers: bothConfig().receivers,
    }
    const errors = validateConfig(duplicate, { slackInstalled: true })
    expect(errors["route.routes.0.group_wait"]).toBeTruthy()
    expect(errors["route.routes.1.group_wait"]).toBeTruthy()

    const validDuplicates: AlertmanagerConfig = {
      route: {
        receiver: "kubehub-slack-bot",
        routes: [
          { receiver: "kubehub-telegram-bot", matchers: ['severity="critical"'], continue: true },
          { receiver: "kubehub-telegram-bot", matchers: ['severity="critical"'] },
        ],
      },
      receivers: bothConfig().receivers,
    }
    expect(validateConfig(sanitizeConfig(validDuplicates), { slackInstalled: true })).toEqual({})
  })
})

describe("parseGroupBy", () => {
  it("splits and trims comma separated labels", () => {
    expect(parseGroupBy(" alertname , cluster ,")).toEqual(["alertname", "cluster"])
  })

  it("returns an empty list for blank input", () => {
    expect(parseGroupBy("  ,  ")).toEqual([])
  })
})
