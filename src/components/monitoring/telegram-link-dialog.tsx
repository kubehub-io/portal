"use client"

import { useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useCreateTelegramLink, useTelegramLinked } from "@/hooks/use-monitoring"
import { CheckCircle, Copy, ExternalLink, Loader2 } from "lucide-react"

/** After this long without a confirmation, offer a fresh code. */
const SOFT_TIMEOUT_MS = 120_000

export interface TelegramLinkDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function formatExpiry(expiresAt: string): string {
  const date = new Date(expiresAt)
  return Number.isNaN(date.getTime()) ? expiresAt : date.toLocaleString()
}

/**
 * Deep-link onboarding for Telegram: mint a code, let the user confirm with
 * the bot in a private chat, then poll until the tenant reports linked.
 * Closing stops polling but does not cancel the code server-side.
 */
export function TelegramLinkDialog({ open, onOpenChange }: TelegramLinkDialogProps) {
  const queryClient = useQueryClient()
  const createLink = useCreateTelegramLink()
  const link = createLink.data

  const [now, setNow] = useState(() => Date.now())
  const [keepWaitingAt, setKeepWaitingAt] = useState(0)
  const [copiedForCode, setCopiedForCode] = useState<string | null>(null)
  const wasOpen = useRef(false)
  const copied = !!link && copiedForCode === link.code

  // Mint a fresh code every time the dialog is opened (and on retry/regenerate).
  useEffect(() => {
    if (open && !wasOpen.current) {
      wasOpen.current = true
      createLink.mutate()
    }
    if (!open) wasOpen.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const expiresAtMs = link ? Date.parse(link.expires_at) : Number.NaN
  const expired = !!link && !Number.isNaN(expiresAtMs) && expiresAtMs <= now
  const setupUnavailable = !!link && !link.deep_link && !link.bot_username
  // The soft timeout runs from when the current code was minted; choosing
  // "Keep waiting" (or minting a new code) restarts it.
  const waitingSince = Math.max(createLink.submittedAt, keepWaitingAt)
  const softTimedOut =
    !!link && !expired && !setupUnavailable && waitingSince > 0 && now - waitingSince >= SOFT_TIMEOUT_MS

  const linkedQuery = useTelegramLinked({
    enabled: open && !!link && !setupUnavailable && !expired,
  })
  // Only react to the shared cached status while this dialog is open: when
  // closed, an already-linked cache entry must not trigger invalidation.
  const linked = open && linkedQuery.data === true

  // Tick once a second while waiting so expiry and the soft timeout are shown.
  useEffect(() => {
    if (!open || !link || linked || expired) return
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [open, link, linked, expired])

  // On the flip to linked, refresh the alertconfig behind this dialog so a
  // stale draft cannot drop the server-injected Telegram entry on save.
  useEffect(() => {
    if (linked) {
      queryClient.invalidateQueries({ queryKey: ["monitoring", "alertconfig"] })
    }
  }, [linked, queryClient])

  const handleOpenChange = (next: boolean) => {
    if (!next && linked) {
      queryClient.invalidateQueries({ queryKey: ["monitoring", "alertconfig"] })
    }
    onOpenChange(next)
  }

  const handleRegenerate = () => {
    createLink.mutate()
  }

  const handleKeepWaiting = () => {
    setKeepWaitingAt(Date.now())
  }

  const handleCopy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.code)
      setCopiedForCode(link.code)
    } catch {
      setCopiedForCode(null)
    }
  }

  const botHandle = link?.bot_username ? `@${link.bot_username.replace(/^@/, "")}` : undefined

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Connect Telegram</DialogTitle>
          <DialogDescription>
            Connect your private Telegram chat to receive alerts. Group chats don&apos;t work —
            open a private chat with the bot instead.
          </DialogDescription>
        </DialogHeader>

        {createLink.isPending ? (
          <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Generating your connection code…
          </div>
        ) : createLink.isError ? (
          <div className="space-y-3">
            <p className="text-sm text-destructive">
              Couldn&apos;t start Telegram connection. Please try again.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button onClick={() => createLink.mutate()}>Retry</Button>
            </DialogFooter>
          </div>
        ) : linked ? (
          <div className="space-y-3">
            <div role="status" aria-live="polite" className="space-y-2">
              <p className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle className="h-5 w-5 text-green-500" />
                Telegram connected. The bot confirmed in your chat, and alerts will be sent there.
              </p>
            </div>
            <DialogFooter>
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : setupUnavailable ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Telegram connection isn&apos;t available yet. Please ask your administrator to finish
              setting it up, then try again.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button onClick={() => createLink.mutate()}>Retry</Button>
            </DialogFooter>
          </div>
        ) : link && expired ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This connection code has expired. Generate a new code to connect Telegram.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button onClick={handleRegenerate}>Generate new code</Button>
            </DialogFooter>
          </div>
        ) : link ? (
          <div className="space-y-4">
            {link.deep_link && (
              <div>
                <Button asChild className="w-full">
                  <a href={link.deep_link} target="_blank" rel="noreferrer" aria-label="Open Telegram (opens in a new tab)">
                    <ExternalLink className="h-4 w-4" />
                    Open Telegram
                  </a>
                </Button>
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="telegram-link-code" className="text-xs text-muted-foreground">
                Or copy this code and send it to the bot
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="telegram-link-code"
                  aria-label="Telegram connection code"
                  readOnly
                  value={link.code}
                  className="h-8 font-mono text-xs"
                />
                <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={handleCopy}>
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              {botHandle ? (
                <p className="text-sm text-muted-foreground">
                  Open Telegram, find {botHandle}, send <span className="font-mono">/start {link.code}</span> in a
                  private chat.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Send <span className="font-mono">/start {link.code}</span> to the bot in a private chat.
                </p>
              )}
              <p className="text-xs text-muted-foreground">This code expires at {formatExpiry(link.expires_at)}.</p>
            </div>

            {softTimedOut ? (
              <div className="space-y-3 rounded-md border px-3 py-2">
                <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                  Still waiting for you to confirm in Telegram.
                  {linkedQuery.isError && (
                    <span className="text-xs text-muted-foreground">Couldn&apos;t check the status yet — keep this open and we&apos;ll keep trying.</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={handleRegenerate}>
                    Generate new code
                  </Button>
                  <Button size="sm" variant="outline" onClick={handleKeepWaiting}>
                    Keep waiting
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Generating a new code invalidates the previous one straight away.
                </p>
              </div>
            ) : (
              <div role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Waiting for Telegram confirmation…
                {linkedQuery.isError && (
                  <span className="text-xs">Couldn&apos;t check the status yet — keep this open and we&apos;ll keep trying.</span>
                )}
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Closing this dialog doesn&apos;t cancel this code. Reopening will generate a new code.
            </p>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
