"use client"

import { useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import type { ClusterShellWorkbenchStatus } from "@/components/resources/cluster-shell"
import { toVisibleCommandText } from "@/lib/deeplink-content"
import { Loader2, Terminal } from "lucide-react"

export interface ShellCommandDialogProps {
  /** Decoded command text, or null when the link payload could not be decoded. */
  command: string | null
  /** Live shell status while the shell launches in the background. */
  shellStatus: ClusterShellWorkbenchStatus | null
  clusterName?: string
  open: boolean
  /** Send the command into the shell. Returns false when the shell is not connected. */
  onApprove: () => boolean
  onCancel: () => void
}

function shellStatusText(status: ClusterShellWorkbenchStatus | null): string {
  if (!status) return "Starting shell in the background…"
  if (status.connected) return "Shell connected and ready."
  switch (status.phase) {
    case "disabled":
      return "Agent Sandbox is not enabled for this cluster, so the shell cannot start."
    case "error":
      return status.error ?? "Failed to start the shell."
    case "ready":
      return "Shell is starting; connecting the terminal…"
    default:
      return "Starting shell in the background…"
  }
}

export function ShellCommandDialog({
  command,
  shellStatus,
  clusterName,
  open,
  onApprove,
  onCancel,
}: ShellCommandDialogProps) {
  const [sendError, setSendError] = useState<string | null>(null)
  const invalid = !command || command.trim() === ""
  const connected = shellStatus?.connected === true
  const shellFailed =
    shellStatus?.phase === "error" || shellStatus?.phase === "disabled"

  const handleOpenChange = (next: boolean) => {
    if (!next) onCancel()
  }

  const handleApprove = () => {
    setSendError(null)
    if (!onApprove()) {
      setSendError("The shell is not connected yet. Wait for it to connect, then try again.")
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Terminal className="h-5 w-5" />
            Run a shell command?
          </DialogTitle>
          <DialogDescription>
            This link asks to run a command
            {clusterName ? (
              <>
                {" "}
                in the <strong>{clusterName}</strong> cluster shell
              </>
            ) : (
              " in the cluster shell"
            )}
            . Nothing has been run yet — review the command below, then approve to send it to the
            shell.
          </DialogDescription>
        </DialogHeader>

        {invalid ? (
          <p className="text-sm text-destructive">
            This shell command link is invalid or empty. Ask whoever sent it for a new link.
          </p>
        ) : (
          <>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/50 p-3 font-mono text-sm">
              {toVisibleCommandText(command)}
            </pre>
            <p className="text-sm text-muted-foreground">
              Approving sends this command to the shell, where it runs with your cluster
              credentials. Only approve commands you trust.
            </p>
          </>
        )}

        <p
          className={
            shellFailed
              ? "flex items-center gap-2 text-sm text-destructive"
              : "flex items-center gap-2 text-sm text-muted-foreground"
          }
          role="status"
        >
          {!connected && !shellFailed && <Loader2 className="h-4 w-4 animate-spin" />}
          {shellStatusText(shellStatus)}
          {sendError ? ` ${sendError}` : ""}
        </p>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          {!invalid && (
            <Button onClick={handleApprove} disabled={!connected}>
              Approve &amp; run
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
