"use client"

import { useEffect, useState } from "react"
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
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  useApproveElevatedPermission,
  useElevatedPermissionStatus,
} from "@/hooks/use-elevated-permission"
import type { ElevatedPermissionStatusResponse } from "@/lib/api/control-plane"
import { CheckCircle, Loader2 } from "lucide-react"
import { isStandaloneWindow } from "@/lib/window-mode"

/** Seconds to show the "window will be closed" countdown after approval. */
const CLOSE_COUNTDOWN_SECONDS = 3

const VALID_FOR_OPTIONS = ["5m", "10m", "15m"] as const
const MAX_RENEW_MIN = 0
const MAX_RENEW_MAX = 10

export interface JitApproveDialogProps {
  /** Cluster named in the deep link. */
  clusterName: string
  /** Elevated permission request id from the deep link. */
  requestId: string
  open?: boolean
  onClose: () => void
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      {/* Long values (service account refs, binding names) wrap instead of overflowing. */}
      <dd className="min-w-0 flex-1 break-words text-right text-sm font-medium">{value}</dd>
    </div>
  )
}

function formatUnix(seconds?: number): string | undefined {
  if (!seconds) return undefined
  return new Date(seconds * 1000).toLocaleString()
}

function formatSeconds(seconds?: number): string | undefined {
  if (!seconds) return undefined
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0 ? `${minutes}m${rest ? `${rest}s` : ""}` : `${rest}s`
}

/** Read-only summary of an already-approved grant from the status response. */
function ApprovedFromStatus({ info }: { info: ElevatedPermissionStatusResponse }) {
  const bindings = info.bindings ?? []
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm font-medium">
        <CheckCircle className="h-5 w-5 text-green-500" />
        Permission approved
      </p>
      {info.approval_unknown && (
        <p className="text-xs text-muted-foreground">
          The bindings could not be read, so this state comes from the request expiry alone.
        </p>
      )}
      <dl className="divide-y">
        {bindings.map((binding) => (
          <DetailRow
            key={`${binding.kind}/${binding.name}`}
            label={binding.kind}
            value={binding.namespace ? `${binding.name} (${binding.namespace})` : binding.name}
          />
        ))}
        {formatSeconds(info.valid_for) && (
          <DetailRow label="Valid for" value={formatSeconds(info.valid_for)!} />
        )}
        {info.max_renew !== undefined && (
          <DetailRow label="Max renewals" value={String(info.max_renew)} />
        )}
        {formatUnix(info.not_after) && (
          <DetailRow label="Not after" value={formatUnix(info.not_after)!} />
        )}
        {info.approver && <DetailRow label="Approver" value={info.approver} />}
      </dl>
    </div>
  )
}

export function JitApproveDialog({
  clusterName,
  requestId,
  open = true,
  onClose,
}: JitApproveDialogProps) {
  const status = useElevatedPermissionStatus(clusterName, requestId)
  const [validFor, setValidFor] = useState<string>("5m")
  const [maxRenew, setMaxRenew] = useState("0")
  const [formError, setFormError] = useState<string | null>(null)
  const approve = useApproveElevatedPermission()

  const info = status.data
  const result = approve.data

  // A popup window (an app opening the deep link) can be closed after
  // approval; a tab the user opened themselves is left alone. Detected once
  // on mount, before any approval, so the countdown only renders in a
  // closable window.
  const [popupWindow] = useState(() => typeof window !== "undefined" && isStandaloneWindow())
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  useEffect(() => {
    if (!result || !popupWindow) return
    const timer = setInterval(() => setElapsedSeconds((seconds) => seconds + 1), 1000)
    return () => clearInterval(timer)
  }, [result, popupWindow])
  useEffect(() => {
    // close() is ignored for windows the script did not open; the fallback
    // line stays visible in that case instead of a stuck countdown.
    if (result && popupWindow && elapsedSeconds >= CLOSE_COUNTDOWN_SECONDS) window.close()
  }, [elapsedSeconds, result, popupWindow])

  const title = info?.request.source
    ? `Permission request from ${info.request.source}`
    : "Permission request"

  const handleOpenChange = (next: boolean) => {
    if (!next && !approve.isPending) onClose()
  }

  const handleApprove = () => {
    setFormError(null)
    const renew = maxRenew.trim()
    if (!/^\d+$/.test(renew) || Number(renew) < MAX_RENEW_MIN || Number(renew) > MAX_RENEW_MAX) {
      setFormError(`Max renew must be a whole number between ${MAX_RENEW_MIN} and ${MAX_RENEW_MAX}`)
      return
    }
    approve.mutate({
      clusterName,
      requestId,
      req: { validFor, maxRenew: Number(renew) },
    })
  }

  const errorMessage =
    formError ?? (approve.error instanceof Error ? approve.error.message : null)

  const roleLabel = info?.permission.role
    ? "Role"
    : info?.permission.cluster_role
      ? "ClusterRole"
      : "Role / ClusterRole"
  // The API sends "" for the unused one of role/clusterRole, so fall back on
  // emptiness, not just nullishness.
  const roleValue = info?.permission.role || info?.permission.cluster_role || "—"

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Review the access requested by this application before approving it.
          </DialogDescription>
        </DialogHeader>

        {status.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading request...
          </div>
        ) : status.error ? (
          <>
            <p className="text-sm text-destructive">
              {status.error instanceof Error
                ? status.error.message
                : "This permission request could not be loaded."}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : result ? (
          <>
            <div className="space-y-3">
              <p className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle className="h-5 w-5 text-green-500" />
                Permission approved
              </p>
              <dl className="divide-y">
                {result.role_binding_name && (
                  <DetailRow label="RoleBinding" value={result.role_binding_name} />
                )}
                {result.cluster_role_binding_name && (
                  <DetailRow label="ClusterRoleBinding" value={result.cluster_role_binding_name} />
                )}
                {result.details?.valid_for && (
                  <DetailRow label="Valid for" value={result.details.valid_for} />
                )}
                {result.details?.max_renew && (
                  <DetailRow label="Max renewals" value={result.details.max_renew} />
                )}
              </dl>
            </div>
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
            {popupWindow && (
              <p className="text-center text-sm text-muted-foreground" role="status">
                {elapsedSeconds < CLOSE_COUNTDOWN_SECONDS
                  ? `jitRequest approved, window will be closed in ${CLOSE_COUNTDOWN_SECONDS - elapsedSeconds}`
                  : "jitRequest approved, you can close this window now"}
              </p>
            )}
          </>
        ) : info?.state === "approved" ? (
          <>
            <ApprovedFromStatus info={info} />
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <dl className="divide-y rounded-md border px-3">
              <DetailRow
                label="Service account"
                value={
                  info
                    ? `${info.request.service_account_namespace}/${info.request.service_account_name}`
                    : "—"
                }
              />
              <DetailRow label={roleLabel} value={roleValue} />
              <DetailRow label="Cluster" value={info?.cluster_name ?? clusterName} />
              <DetailRow
                label="Namespace"
                // Empty means a cluster-scoped grant (ClusterRoleBinding); the
                // service account's own namespace is not the granted scope.
                value={info?.permission.namespace || "{cluster-wide}"}
              />
              {info?.permission.binding_kind && (
                <DetailRow label="Binding" value={info.permission.binding_kind} />
              )}
            </dl>

            {info?.state === "expired" && (
              <p className="rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                This request has expired. Ask the requesting application to issue a new request,
                then open the new link.
              </p>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="elevated-permission-valid-for">Valid for</Label>
                <Select value={validFor} onValueChange={setValidFor}>
                  <SelectTrigger id="elevated-permission-valid-for">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VALID_FOR_OPTIONS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="elevated-permission-max-renew">Max renew</Label>
                <Input
                  id="elevated-permission-max-renew"
                  type="number"
                  min={MAX_RENEW_MIN}
                  max={MAX_RENEW_MAX}
                  step={1}
                  inputMode="numeric"
                  value={maxRenew}
                  onChange={(e) => setMaxRenew(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Renewals allowed after the first window (0–10).
                </p>
              </div>
            </div>

            {errorMessage && (
              <p className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {errorMessage}
              </p>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={onClose} disabled={approve.isPending}>
                Cancel
              </Button>
              <Button
                onClick={handleApprove}
                disabled={approve.isPending || info?.state === "expired"}
              >
                {approve.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {approve.isPending ? "Approving..." : "Approve"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
