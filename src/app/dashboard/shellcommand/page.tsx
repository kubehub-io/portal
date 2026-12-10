"use client"

import { Suspense, useCallback, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  ClusterShell,
  type ClusterShellHandle,
  type ClusterShellWorkbenchStatus,
} from "@/components/resources/cluster-shell"
import { ShellCommandDialog } from "@/components/deeplink/shell-command-dialog"
import { decodeBase64Content, toShellInput } from "@/lib/deeplink-content"
import { useClusterStore } from "@/stores/cluster-store"
import { Terminal } from "lucide-react"

function ShellCommandContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const shellRef = useRef<ClusterShellHandle>(null)
  const [shellStatus, setShellStatus] = useState<ClusterShellWorkbenchStatus | null>(null)
  const [sent, setSent] = useState(false)

  const encoded = searchParams.get("command")
  const command = useMemo(() => decodeBase64Content(encoded), [encoded])
  const valid = command !== null && command.trim() !== ""

  const handleShellStatusChange = useCallback((status: ClusterShellWorkbenchStatus) => {
    setShellStatus(status)
  }, [])

  // Approve: type the reviewed command into the background shell session and
  // run it, then reveal the terminal. The command parameter is removed from
  // the URL so a reload cannot re-show (or re-run) this approval.
  const handleApprove = useCallback((): boolean => {
    if (!command || sent) return false
    if (!shellRef.current?.sendInput(toShellInput(command))) return false
    setSent(true)
    router.replace("/dashboard/shellcommand")
    return true
  }, [command, router, sent])

  const handleCancel = useCallback(() => {
    router.replace("/dashboard")
  }, [router])

  // After approval the parameter is stripped from the URL; `sent` (not the
  // parameter) then keeps the live shell mounted.
  if (!sent && encoded !== null && !valid) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Shell command</h2>
          <p className="text-muted-foreground">
            This link does not contain a valid base64-encoded command. Ask whoever sent it for a
            new link.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard">Go to dashboard</Link>
        </Button>
      </div>
    )
  }

  if (!sent && !encoded) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Shell command</h2>
          <p className="text-muted-foreground">
            This link is missing its command parameter. Open the link provided by the requesting
            application.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard">Go to dashboard</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4" />
            <h2 className="text-2xl font-bold tracking-tight">Shell Command</h2>
          </div>
          <p className="mt-1 text-sm leading-none text-muted-foreground">
            {activeCluster ? `${activeCluster.metadata.name} / shell command` : "No active cluster"}
            {sent && (
              <Badge variant="success" className="ml-2">
                Command sent
              </Badge>
            )}
          </p>
        </div>
      </div>
      <div className="flex-1 min-h-0">
        {/* The shell launches (sandbox pod + terminal session) in the
            background while the confirmation dialog is shown on top. The
            command is only typed into it after explicit approval. */}
        <ClusterShell ref={shellRef} onStatusChange={handleShellStatusChange} />
      </div>
      <ShellCommandDialog
        command={command}
        shellStatus={shellStatus}
        clusterName={activeCluster?.metadata.name}
        open={!sent}
        onApprove={handleApprove}
        onCancel={handleCancel}
      />
    </div>
  )
}

export default function ShellCommandPage() {
  return (
    <Suspense fallback={null}>
      <ShellCommandContent />
    </Suspense>
  )
}
