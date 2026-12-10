"use client"

import { useMemo, useState } from "react"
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
import { useApproveJITRequest } from "@/hooks/use-jit"
import {
  getJitClusterName,
  getJitRoleRef,
  isJitTokenExpired,
  parseJitRequestToken,
  validateJitMaxRenew,
  JIT_MAX_RENEW_MAX,
  JIT_MAX_RENEW_MIN,
  JIT_VALID_FOR_OPTIONS,
} from "@/lib/jit"
import { CheckCircle, Loader2 } from "lucide-react"

export interface JitApproveDialogProps {
  /** Raw signed JIT request token (`requestToken` query parameter). */
  token: string
  open?: boolean
  onClose: () => void
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="break-all text-right text-sm font-medium">{value}</dd>
    </div>
  )
}

export function JitApproveDialog({ token, open = true, onClose }: JitApproveDialogProps) {
  const claims = useMemo(() => parseJitRequestToken(token), [token])
  const [validFor, setValidFor] = useState<string>("5m")
  const [maxRenew, setMaxRenew] = useState("0")
  const [formError, setFormError] = useState<string | null>(null)
  const approve = useApproveJITRequest()

  const expired = claims ? isJitTokenExpired(claims) : false
  const clusterName = claims ? getJitClusterName(claims) : undefined
  const roleRef = claims ? getJitRoleRef(claims) : null
  const result = approve.data

  const title = claims?.azp ? `Permission request from ${claims.azp}` : "Permission request"

  const handleOpenChange = (next: boolean) => {
    if (!next && !approve.isPending) onClose()
  }

  const handleApprove = () => {
    setFormError(null)
    if (!claims) {
      setFormError("This JIT request token is invalid.")
      return
    }
    if (expired) {
      setFormError("This JIT request token has expired.")
      return
    }
    if (!clusterName) {
      setFormError("This request does not name a cluster.")
      return
    }
    const renewError = validateJitMaxRenew(maxRenew)
    if (renewError) {
      setFormError(renewError)
      return
    }
    approve.mutate({
      clusterName,
      req: {
        jitRequestToken: token,
        validFor,
        maxRenew: Number.parseInt(maxRenew, 10),
      },
    })
  }

  const errorMessage =
    formError ?? (approve.error instanceof Error ? approve.error.message : null)

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Review the access requested by this application before approving it.
          </DialogDescription>
        </DialogHeader>

        {!claims ? (
          <>
            <p className="text-sm text-destructive">
              This JIT request link is invalid. Ask the requesting application to issue a new
              permission request.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Cancel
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
          </>
        ) : (
          <>
            <dl className="divide-y rounded-md border px-3">
              <DetailRow label="Service account" value={claims.serviceAccount ?? "—"} />
              {roleRef ? (
                <DetailRow label={roleRef.kind} value={roleRef.name} />
              ) : (
                <DetailRow label="Role / ClusterRole" value="—" />
              )}
              <DetailRow label="Cluster" value={clusterName ?? "—"} />
              <DetailRow label="Namespace" value={claims.namespace ?? "—"} />
            </dl>

            {expired && (
              <p className="rounded-md border border-destructive/50 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                This request token has expired. Ask the requesting application to issue a new
                request, then open the new link.
              </p>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="jit-valid-for">Valid for</Label>
                <Select value={validFor} onValueChange={setValidFor}>
                  <SelectTrigger id="jit-valid-for">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {JIT_VALID_FOR_OPTIONS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="jit-max-renew">Max renew</Label>
                <Input
                  id="jit-max-renew"
                  type="number"
                  min={JIT_MAX_RENEW_MIN}
                  max={JIT_MAX_RENEW_MAX}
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
              <Button onClick={handleApprove} disabled={approve.isPending || expired}>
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
