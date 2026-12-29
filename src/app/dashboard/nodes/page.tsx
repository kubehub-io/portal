"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { StatusBadge, type ColumnDef } from "@/components/resources/data-table"
import { ResourceList } from "@/components/resources/resource-list"
import { useClusterStore } from "@/stores/cluster-store"
import { listControlPlaneNodes, deleteNode } from "@/lib/api/control-plane"
import { listClusterScopedResources, deleteK8sResource } from "@/lib/api/k8s-client"
import type { K8sResource } from "@/lib/api/k8s-client"
import type { ControlPlaneNode } from "@/lib/api/control-plane"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { useNodeJoinToken } from "@/hooks/use-node-join-token"
import { useNodeReconcileToken } from "@/hooks/use-node-reconcile-token"
import { ResourcePageHeader } from "@/components/resources/resource-page-header"
import { ResourceYamlEditDialog, InspectResourceButton } from "@/components/yaml/resource-yaml-edit-dialog"
import { Plus, Info, Loader2, Trash2, AlertTriangle, Clock, Copy, Check, RotateCw } from "lucide-react"

interface MergedNode {
  name: string
  annotations: string[]
  k8s?: K8sResource
  cp?: ControlPlaneNode
}

function formatMemory(value: unknown): string {
  if (typeof value !== "string") return String(value ?? "-")
  const match = value.match(/^(\d+)(\w*)$/)
  if (!match) return value
  const num = parseInt(match[1], 10)
  const unit = match[2]
  if (unit === "Ki") return `${Math.round(num / 1024)} MiB`
  if (unit === "Mi") return `${num} MiB`
  if (unit === "Gi") return `${num * 1024} MiB`
  if (unit === "K" || unit === "k") return `${Math.round(num / 1024 / 1024)} MiB`
  return `${num} ${unit}`
}

function formatCores(cpus: unknown): string {
  if (!Array.isArray(cpus) || cpus.length === 0) return "-"
  let total = 0
  for (const c of cpus) {
    const cores = (c as { cores?: number })?.cores ?? 0
    total += cores
  }
  return String(total)
}

interface NodeAddress {
  type: string
  address: string
}

interface NodeCondition {
  type: string
  status: string
  lastHeartbeatTime?: string
  lastTransitionTime?: string
  reason?: string
  message?: string
}

interface NodeInfo {
  osImage?: string
  architecture?: string
  containerRuntimeVersion?: string
  kernelVersion?: string
  kubeletVersion?: string
}

interface NodeResource {
  cpu?: string
  memory?: string
  disk?: string
}

function getStatusField(node: MergedNode): Record<string, unknown> | undefined {
  return (node.k8s?.status as Record<string, unknown>) ?? undefined
}

function getSpecField(node: MergedNode): Record<string, unknown> | undefined {
  return (node.k8s?.spec as Record<string, unknown>) ?? undefined
}

function getAddresses(node: MergedNode): NodeAddress[] {
  const addresses = getStatusField(node)?.addresses as NodeAddress[] | undefined
  return addresses ?? []
}

function getPhysicalIp(node: MergedNode): string {
  const internal = getAddresses(node).find((a) => a.type === "InternalIP")
  if (internal) return internal.address
  return node.cp?.spec?.meta?.ipv4 ?? "-"
}

function getCiliumCidr(node: MergedNode): string {
  const podCIDR = getSpecField(node)?.podCIDR as string | undefined
  if (podCIDR) return podCIDR
  const podCIDRs = getSpecField(node)?.podCIDRs as string[] | undefined
  if (podCIDRs && podCIDRs.length > 0) return podCIDRs.join(", ")
  return "-"
}

function getNodeInfo(node: MergedNode): NodeInfo {
  const info = getStatusField(node)?.nodeInfo as NodeInfo | undefined
  if (info) return info
  return { osImage: node.cp?.spec?.os, architecture: node.cp?.spec?.arch }
}

function getResource(node: MergedNode): NodeResource {
  const capacity = getStatusField(node)?.capacity as Record<string, unknown> | undefined
  if (capacity) {
    return {
      cpu: typeof capacity.cpu === "string" ? capacity.cpu : undefined,
      memory: typeof capacity.memory === "string" ? formatMemory(capacity.memory) : undefined,
      disk: typeof capacity["ephemeral-storage"] === "string" ? formatMemory(capacity["ephemeral-storage"]) : undefined,
    }
  }
  const memMb = node.cp?.spec?.hardware?.memory?.total_in_mb
  return {
    cpu: formatCores(node.cp?.spec?.hardware?.cpus),
    memory: memMb ? `${memMb} MiB` : undefined,
  }
}

function getConditions(node: MergedNode): NodeCondition[] {
  const conditions = getStatusField(node)?.conditions as NodeCondition[] | undefined
  return conditions ?? []
}

interface NodeTaint {
  key?: string
  value?: string
  effect?: string
}

function getTaints(node: MergedNode): NodeTaint[] {
  const k8sTaints = ((node.k8s?.spec as Record<string, unknown>)?.taints as NodeTaint[] | undefined) ?? []
  const cpTaints = (node.cp?.spec?.taints as NodeTaint[] | undefined) ?? []
  return [...k8sTaints, ...cpTaints]
}

// Most conditions are healthy when True; pressure/availability conditions are healthy when False.
function isConditionHealthy(cond: NodeCondition): boolean {
  const falseIsHealthy = ["MemoryPressure", "DiskPressure", "PIDPressure", "NetworkUnavailable"].includes(cond.type)
  return falseIsHealthy ? cond.status === "False" : cond.status === "True"
}

function formatTokenRemaining(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${minutes}:${String(remainder).padStart(2, "0")}`
}

function NodeCommandPanel({
  command,
  token,
  secondsRemaining,
  isLoading,
  error,
  onRefresh,
  copied,
  onCopy,
  tokenKind,
}: {
  command: string
  token: string | null
  secondsRemaining: number | null
  isLoading: boolean
  error: string | null
  onRefresh: () => void
  copied: boolean
  onCopy: () => void
  tokenKind: "join" | "reconcile"
}) {
  return (
    <div className="space-y-2">
      <div className="relative">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="absolute right-2 top-2 z-10 h-7 px-2 text-xs"
          onClick={onCopy}
          disabled={!token}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <pre className="overflow-x-auto rounded-md bg-muted px-3 py-2 pr-24 text-xs">
          <code className="whitespace-pre-wrap break-all font-mono">{command}</code>
        </pre>
      </div>
      {isLoading && !token && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Issuing {tokenKind} token...
        </div>
      )}
      {error && (
        <div className="flex items-center gap-1.5 text-xs text-destructive">
          <span>Failed to issue {tokenKind} token: {error}</span>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            onClick={onRefresh}
          >
            Retry
          </Button>
        </div>
      )}
      {token && secondsRemaining !== null && (
        <div className="flex items-center gap-1.5 text-xs">
          <Clock className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="text-muted-foreground">
            Token expires in{" "}
            <span className={secondsRemaining <= 120 ? "font-mono text-destructive" : "font-mono text-foreground"}>
              {formatTokenRemaining(secondsRemaining)}
            </span>
          </span>
          {isLoading && (
            <>
              <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
              <span className="text-muted-foreground">Refreshing...</span>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function formatRelativeTime(value?: string): string {
  if (!value) return "-"
  const d = new Date(value)
  if (isNaN(d.getTime())) return value
  const diff = Date.now() - d.getTime()
  const totalSec = Math.max(0, Math.floor(diff / 1000))
  const m = Math.floor(totalSec / 60)
  const h = Math.floor(m / 60)
  const d2 = Math.floor(h / 24)
  const s = totalSec % 60
  if (d2 > 0) return `${d2}d ${h % 24}h ago`
  if (h > 0) return `${h}h ${m % 60}m ago`
  if (m > 0) return `${m}m ${s}s ago`
  return `${totalSec}s ago`
}

function NodesContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const isOffline = activeCluster?.status?.state?.toLowerCase() === "stopped"
  const clusterDns = activeCluster?.status.publicDns

  const cpQuery = useQuery({
    queryKey: ["cp-nodes", activeCluster?.metadata.name],
    queryFn: () => listControlPlaneNodes(activeCluster!.metadata.name),
    enabled: !!activeCluster,
    retry: false,
  })

  const k8sQuery = useQuery({
    queryKey: ["k8s-nodes", activeCluster?.metadata.name, clusterDns],
    queryFn: async () => {
      const list = await listClusterScopedResources<K8sResource>(activeCluster!, {
        version: "v1",
        resource: "nodes",
      })
      return list.items ?? []
    },
    enabled: !!activeCluster && !!clusterDns && !isOffline,
    retry: false,
    refetchInterval: 10_000,
  })

  const mergedNodes = useMemo(() => {
    const cpNodes: ControlPlaneNode[] = cpQuery.error ? [] : (cpQuery.data ?? [])
    const k8sNodes: K8sResource[] = k8sQuery.error ? [] : (k8sQuery.data ?? [])

    // The control plane registers nodes under the raw OS hostname, while the
    // kubelet canonicalizes its node name (trimmed, lower-cased). Compare
    // canonical names so a hostname such as "Node-02" still merges with the
    // Kubernetes node "node-02" instead of splitting into a disconnected
    // control-plane row and an unexpected Kubernetes-only row.
    const canonicalName = (name: string) => name.trim().toLowerCase()
    const cpByCanonicalName = new Map(cpNodes.map((n) => [canonicalName(n.metadata.name), n]))
    const k8sByCanonicalName = new Map(k8sNodes.map((n) => [canonicalName(n.metadata.name), n]))

    const merged: MergedNode[] = []

    for (const cpNode of cpNodes) {
      const name = cpNode.metadata.name
      const k8sNode = k8sByCanonicalName.get(canonicalName(name))
      merged.push({
        name,
        annotations: k8sNode ? [] : ["disconnected"],
        cp: cpNode,
        k8s: k8sNode,
      })
    }

    for (const k8sNode of k8sNodes) {
      const name = k8sNode.metadata.name
      if (!cpByCanonicalName.has(canonicalName(name))) {
        merged.push({
          name,
          annotations: ["unexpected"],
          k8s: k8sNode,
          cp: undefined,
        })
      }
    }

    return merged
  }, [cpQuery.data, cpQuery.error, k8sQuery.data, k8sQuery.error])

  // ?addNode=1 (from the setup prompt) opens the dialog on first render.
  const wantsAddNode = searchParams.get("addNode") === "1"
  const [addOpen, setAddOpen] = useState(wantsAddNode && !isOffline)
  const [clusterStoppedOpen, setClusterStoppedOpen] = useState(wantsAddNode && isOffline)
  const [scriptCopied, setScriptCopied] = useState(false)
  const [reconcileScriptCopied, setReconcileScriptCopied] = useState(false)

  // Remove the one-shot flag from the URL after the dialog has opened.
  useEffect(() => {
    if (!wantsAddNode) return
    const next = new URLSearchParams(searchParams.toString())
    next.delete("addNode")
    const query = next.toString()
    router.replace(`/dashboard/nodes${query ? `?${query}` : ""}`, { scroll: false })
  }, [router, searchParams, wantsAddNode])

  const {
    token: joinToken,
    secondsRemaining: joinTokenRemaining,
    isLoading: isJoinTokenLoading,
    error: joinTokenError,
    refresh: refreshJoinToken,
  } = useNodeJoinToken(activeCluster?.metadata.name, addOpen)

  const [inspectTarget, setInspectTarget] = useState<string | null>(null)
  const [reconcileTarget, setReconcileTarget] = useState<MergedNode | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<MergedNode | null>(null)
  const [deleteError, setDeleteError] = useState("")
  const {
    token: reconcileToken,
    secondsRemaining: reconcileTokenRemaining,
    isLoading: isReconcileTokenLoading,
    error: reconcileTokenError,
    refresh: refreshReconcileToken,
  } = useNodeReconcileToken(
    activeCluster?.metadata.name,
    reconcileTarget?.name,
    !!reconcileTarget,
  )
  const queryClient = useQueryClient()
  const deleteNodeMutation = useMutation({
    mutationFn: async (node: MergedNode) => {
      if (node.cp) {
        await deleteNode(activeCluster!.metadata.name, node.name)
      }
      if (node.k8s) {
        await deleteK8sResource(activeCluster!, null, { version: "v1", resource: "nodes" }, node.name)
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cp-nodes", activeCluster?.metadata.name] })
      queryClient.invalidateQueries({ queryKey: ["k8s-nodes", activeCluster?.metadata.name, clusterDns] })
    },
  })

  const isLoading = cpQuery.isLoading || (!!clusterDns && k8sQuery.isLoading)
  const error = cpQuery.error && k8sQuery.error ? cpQuery.error : null

  const columns = [
    {
      key: "name",
      label: "Name",
      render: (value: unknown) => (
        <span className="text-xs font-medium">{String(value ?? "-")}</span>
      ),
    },
    {
      key: "ip",
      label: "Node IP",
      render: (_value: unknown, item: Record<string, unknown>) => {
        const node = item as unknown as MergedNode
        const physical = getPhysicalIp(node)
        const cilium = getCiliumCidr(node)
        return (
          <div className="space-y-1 py-1">
            <div className="text-xs">
              <span className="text-muted-foreground">Physical: </span>
              <span className="font-mono">{physical}</span>
            </div>
            <div className="text-xs">
              <span className="text-muted-foreground">Cilium CIDR: </span>
              <span className="font-mono">{cilium}</span>
            </div>
          </div>
        )
      },
    },
    {
      key: "osarch",
      label: "OS / Arch",
      render: (_value: unknown, item: Record<string, unknown>) => {
        const node = item as unknown as MergedNode
        const info = getNodeInfo(node)
        return (
          <div className="space-y-1 py-1 text-xs">
            <div><span className="text-muted-foreground">OS: </span>{String(info.osImage ?? "-")}</div>
            <div><span className="text-muted-foreground">Arch: </span>{String(info.architecture ?? "-")}</div>
            <div><span className="text-muted-foreground">Runtime: </span>{String(info.containerRuntimeVersion ?? "-")}</div>
            <div><span className="text-muted-foreground">Kernel: </span>{String(info.kernelVersion ?? "-")}</div>
            <div><span className="text-muted-foreground">Kubelet: </span>{String(info.kubeletVersion ?? "-")}</div>
          </div>
        )
      },
    },
    {
      key: "resource",
      label: "Resource",
      render: (_value: unknown, item: Record<string, unknown>) => {
        const node = item as unknown as MergedNode
        const res = getResource(node)
        return (
          <div className="space-y-1 py-1 text-xs">
            <div><span className="text-muted-foreground">CPU: </span>{String(res.cpu ?? "-")}</div>
            <div><span className="text-muted-foreground">Mem: </span>{String(res.memory ?? "-")}</div>
            <div><span className="text-muted-foreground">Disk: </span>{String(res.disk ?? "-")}</div>
          </div>
        )
      },
    },
    {
      key: "status",
      label: "Status",
      render: (_value: unknown, item: Record<string, unknown>) => {
        const node = item as unknown as MergedNode
        if (node.k8s) {
          const conditions = (node.k8s.status as Record<string, unknown>)?.conditions as
            | Array<{ type: string; status: string; lastHeartbeatTime?: string }>
            | undefined
          const readyCond = conditions?.find((c) => c.type === "Ready")
          if (readyCond?.status === "True") {
            const lastHeartbeat = readyCond.lastHeartbeatTime ? new Date(readyCond.lastHeartbeatTime).getTime() : 0
            const fiveMinutesAgo = Date.now() - 5 * 60 * 1000
            if (lastHeartbeat < fiveMinutesAgo) {
              return <span className="text-xs text-red-600 font-medium">Offline</span>
            }
            return <span className="text-xs text-green-600 font-medium">Ready</span>
          }
          return readyCond ? <StatusBadge status={readyCond.status} /> : <StatusBadge status="Unknown" />
        }
        if (node.cp?.status?.ready) return <span className="text-xs text-green-600 font-medium">Ready</span>
        return <span className="text-xs text-muted-foreground">Not Connected</span>
      },
    },
    {
      key: "conditions",
      label: "Conditions",
      render: (_value: unknown, item: Record<string, unknown>) => {
        const node = item as unknown as MergedNode
        const conditions = getConditions(node)
        if (conditions.length === 0) return <span className="text-xs text-muted-foreground">-</span>
        return (
          <div className="space-y-1 py-1">
            {conditions.map((c) => {
              const healthy = isConditionHealthy(c)
              const ts = healthy
                ? c.lastHeartbeatTime ?? c.lastTransitionTime
                : c.lastTransitionTime ?? c.lastHeartbeatTime
              return (
                <div key={c.type} className="flex items-center gap-1.5 text-xs">
                  <Badge variant={healthy ? "success" : "destructive"} className="text-[10px]">{c.status}</Badge>
                  <span className="font-medium">{c.type}</span>
                  <span className="text-muted-foreground">({formatRelativeTime(ts)})</span>
                </div>
              )
            })}
          </div>
        )
      },
    },
    {
      key: "annotations",
      label: "",
      render: (_value: unknown, item: Record<string, unknown>) => {
        const node = item as unknown as MergedNode
        return (
          <div className="flex gap-1">
            {node.annotations.includes("unexpected") && (
              <Badge variant="warning" className="text-[10px]">Unexpected</Badge>
            )}
            {node.annotations.includes("disconnected") && (
              <Badge variant="destructive" className="text-[10px]">Disconnected</Badge>
            )}
          </div>
        )
      },
    },
    {
      key: "actions",
      label: "",
      render: (_value: unknown, item: Record<string, unknown>) => {
        const node = item as unknown as MergedNode
        const taints = getTaints(node)
        return (
          <div className="flex items-center gap-1">
            {taints.length > 0 && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="cursor-help">
                      <AlertTriangle className="h-4 w-4 text-yellow-500" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="left">
                    <div className="font-mono text-xs">
                      {taints.map((t, i) => (
                        <div key={i}>{t.key}{t.value ? `=${t.value}` : ""}:{t.effect ?? "NoSchedule"}</div>
                      ))}
                    </div>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {node.k8s && (
              <InspectResourceButton onClick={() => setInspectTarget(node.name)} />
            )}
            {node.cp && (
              <Button
                variant="ghost"
                size="icon"
                title="Reconcile Node"
                aria-label={`Reconcile node ${node.name}`}
                onClick={() => setReconcileTarget(node)}
              >
                <RotateCw className="h-4 w-4" />
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(node)}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        )
      },
    },
  ]

  // Keep `annotations` intact: the annotations column render reads the
  // MergedNode string array to show Unexpected/Disconnected badges.
  const tableData = mergedNodes.map((n) => ({
    ...n,
    status: "",
  })) as unknown as Record<string, unknown>[]

  const joinCommand = `ARCH="$(uname -m | sed 's/aarch64/arm64/')"
sudo curl -fsSL -o /usr/bin/kubehubcli \\
  https://github.com/kubehub-io/cli/releases/latest/download/cli_Linux_\${ARCH}
sudo chmod +x /usr/bin/kubehubcli
sudo kubehubcli node join --cluster ${activeCluster?.metadata.name ?? "<cluster-name>"} --device-mode --token ${joinToken?.nodeJoinToken ?? "<token>"}`

  const reconcileCommand = `ARCH="$(uname -m | sed 's/aarch64/arm64/')"
sudo curl -fsSL -o /usr/bin/kubehubcli \\
  https://github.com/kubehub-io/cli/releases/latest/download/cli_Linux_\${ARCH}
sudo chmod +x /usr/bin/kubehubcli
sudo kubehubcli node reconcile --cluster ${activeCluster?.metadata.name ?? "<cluster-name>"} --node ${reconcileTarget?.name ?? "<node-name>"} --token ${reconcileToken?.nodeReconcileToken ?? "<token>"}`

  async function copyJoinCommand() {
    try {
      await navigator.clipboard.writeText(joinCommand)
      setScriptCopied(true)
      window.setTimeout(() => setScriptCopied(false), 2000)
    } catch {
      setScriptCopied(false)
    }
  }

  async function copyReconcileCommand() {
    try {
      await navigator.clipboard.writeText(reconcileCommand)
      setReconcileScriptCopied(true)
      window.setTimeout(() => setReconcileScriptCopied(false), 2000)
    } catch {
      setReconcileScriptCopied(false)
    }
  }

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        title="Nodes"
        subtitle={
          <span className="flex items-center gap-2">
            {activeCluster ? `${activeCluster.metadata.name} / nodes` : "No active cluster"}
            {isOffline && <Badge variant="warning">Offline</Badge>}
          </span>
        }
        actions={activeCluster ? (
          <Button onClick={() => isOffline ? setClusterStoppedOpen(true) : setAddOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add Node
          </Button>
        ) : undefined}
      />

      {isOffline && (
        <div className="flex items-center gap-2 rounded-md border border-yellow-200 bg-yellow-50 dark:bg-yellow-950/20 px-4 py-3 text-sm text-yellow-800 dark:text-yellow-200">
          <Info className="h-4 w-4 shrink-0" />
          Cluster is offline — showing nodes from control plane API
        </div>
      )}

      {!isOffline && k8sQuery.error && !cpQuery.error && (
        <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/20 px-4 py-3 text-sm text-blue-800 dark:text-blue-200">
          <Info className="h-4 w-4 shrink-0" />
          Kubernetes API is unreachable — nodes shown from control plane only
        </div>
      )}

      {cpQuery.error && !k8sQuery.error && (
        <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/20 px-4 py-3 text-sm text-blue-800 dark:text-blue-200">
          <Info className="h-4 w-4 shrink-0" />
          Control plane API is unreachable — nodes shown from Kubernetes only
        </div>
      )}

      {k8sQuery.isFetching && cpQuery.isFetching && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          Loading nodes...
        </div>
      )}

      <NodeTable
        key={activeCluster?.metadata.name ?? "none"}
        columns={columns}
        tableData={tableData}
        isLoading={isLoading && mergedNodes.length === 0}
        error={error}
      />

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Node</DialogTitle>
            <DialogDescription>
              Follow these steps to add a new node to <span className="font-mono font-medium text-foreground">{activeCluster?.metadata.name}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 text-sm">
            <div className="space-y-1.5">
              <h4 className="font-semibold">1. Prepare the node</h4>
              <p className="text-muted-foreground">
                The node must have a Linux OS installed. See{" "}
                <a href="https://docs.kubehub.io/how_to_onboard_node/" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                  How to onboard node
                </a>{" "}
                for requirements.
              </p>
            </div>
            <div className="space-y-1.5">
              <h4 className="font-semibold">2. SSH and run the join command</h4>
              <p className="text-muted-foreground">SSH into the new node and run (do SSH to it, so your login experience on step 3 is easier):</p>
              <NodeCommandPanel
                command={joinCommand}
                token={joinToken?.nodeJoinToken ?? null}
                secondsRemaining={joinTokenRemaining}
                isLoading={isJoinTokenLoading}
                error={joinTokenError}
                onRefresh={() => { void refreshJoinToken() }}
                copied={scriptCopied}
                onCopy={() => { void copyJoinCommand() }}
                tokenKind="join"
              />
              <p className="text-muted-foreground">
                View the CLI source:{" "}
                <a href="https://github.com/kubehub-io/cli" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                  github.com/kubehub-io/cli
                </a>
              </p>
            </div>
            <div className="space-y-1.5">
              <h4 className="font-semibold">3. Device login</h4>
              <p className="text-muted-foreground">
                The CLI will prompt you to visit a URL and enter a device code to authenticate.
              </p>
            </div>
            <div className="space-y-1.5">
              <h4 className="font-semibold">4. Follow the prompts</h4>
              <p className="text-muted-foreground">
                Answer the questions to configure and join the node to the cluster.
              </p>
            </div>
            <div className="space-y-1.5">
              <h4 className="font-semibold">5. Check node status</h4>
              <p className="text-muted-foreground">
                After the setup completes, refresh this page to see the node appear in the list.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!reconcileTarget}
        onOpenChange={(open) => {
          if (!open) {
            setReconcileTarget(null)
            setReconcileScriptCopied(false)
          }
        }}
      >
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reconcile Node</DialogTitle>
            <DialogDescription>
              Reconcile <span className="font-mono font-medium text-foreground">{reconcileTarget?.name}</span> with cluster{" "}
              <span className="font-mono font-medium text-foreground">{activeCluster?.metadata.name}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 text-sm">
            <div className="space-y-1.5">
              <h4 className="font-semibold">Run the reconcile command on the node</h4>
              <p className="text-muted-foreground">
                SSH into the existing node and run this command. It uses a short-lived token scoped to this node.
              </p>
              <NodeCommandPanel
                command={reconcileCommand}
                token={reconcileToken?.nodeReconcileToken ?? null}
                secondsRemaining={reconcileTokenRemaining}
                isLoading={isReconcileTokenLoading}
                error={reconcileTokenError}
                onRefresh={() => { void refreshReconcileToken() }}
                copied={reconcileScriptCopied}
                onCopy={() => { void copyReconcileCommand() }}
                tokenKind="reconcile"
              />
            </div>
            <p className="text-muted-foreground">
              View the CLI source:{" "}
              <a href="https://github.com/kubehub-io/cli" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                github.com/kubehub-io/cli
              </a>
            </p>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={clusterStoppedOpen} onOpenChange={setClusterStoppedOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-yellow-500" />
              Cluster Stopped
            </DialogTitle>
            <DialogDescription>
              The cluster <span className="font-mono font-medium text-foreground">{activeCluster?.metadata.name}</span> is currently stopped. You need to start the cluster before adding new nodes.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setClusterStoppedOpen(false)}>OK</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ResourceYamlEditDialog
        open={!!inspectTarget}
        onOpenChange={(open) => { if (!open) setInspectTarget(null) }}
        cluster={activeCluster}
        desc={{ version: "v1", resource: "nodes" }}
        name={inspectTarget ?? ""}
        queryKey="k8s-nodes"
        title="Inspect Node YAML"
        readOnly
      />

      <Dialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) { setDeleteTarget(null); setDeleteError("") } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              Delete Node
            </DialogTitle>
            <DialogDescription>
              {deleteTarget?.cp && deleteTarget?.k8s && (
                <>Are you sure you want to delete node <strong>{deleteTarget?.name}</strong>? This will remove the control plane node object first, then the Kubernetes node object.</>
              )}
              {deleteTarget?.cp && !deleteTarget?.k8s && (
                <>Are you sure you want to delete the control plane node <strong>{deleteTarget?.name}</strong>?</>
              )}
              {!deleteTarget?.cp && deleteTarget?.k8s && (
                <>Are you sure you want to delete the Kubernetes node <strong>{deleteTarget?.name}</strong>?</>
              )}
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <div className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">{deleteError}</div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteTarget(null); setDeleteError("") }}>Cancel</Button>
            <Button variant="destructive" onClick={async () => {
              if (!deleteTarget) return
              setDeleteError("")
              try {
                await deleteNodeMutation.mutateAsync(deleteTarget)
                setDeleteTarget(null)
              } catch (e) {
                setDeleteError(e instanceof Error ? e.message : "Failed to delete node")
              }
            }} disabled={deleteNodeMutation.isPending}>
              {deleteNodeMutation.isPending ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const NODES_PER_PAGE = 10

function NodeTable({
  columns,
  tableData,
  isLoading,
  error,
}: {
  columns: ColumnDef[]
  tableData: Record<string, unknown>[]
  isLoading: boolean
  error: Error | null
}) {
  // Nodes are quota-limited, so keep the fixed page size and hide the picker
  // and filter while still using the shared list controls above the table.
  return (
    <ResourceList
      columns={columns}
      data={tableData}
      isLoading={isLoading}
      error={error}
      defaultPageSize={NODES_PER_PAGE}
      showPageSize={false}
      filterable={false}
      scopeKey="nodes"
    />
  )
}

export default function NodesPage() {
  return (
    <Suspense fallback={null}>
      <NodesContent />
    </Suspense>
  )
}
