"use client"

import { StatusBadge } from "@/components/resources/data-table"
import { ResourceList } from "@/components/resources/resource-list"
import { useK8sEvents } from "@/hooks/use-k8s-resources"
import { useClusterStore } from "@/stores/cluster-store"
import { useState, useMemo, useCallback } from "react"
import { useK8sClusterResources } from "@/hooks/use-k8s-resources"
import { ResourcePageHeader } from "@/components/resources/resource-page-header"
import { ResourceYamlEditDialog, InspectResourceButton } from "@/components/yaml/resource-yaml-edit-dialog"
import { type ResourceDescriptor } from "@/lib/api/k8s-client"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const EVENT_DESC: ResourceDescriptor = { version: "v1", resource: "events" }

export default function EventsPage() {
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const namespace = useClusterStore((s) => s.activeNamespace)
  const setNamespace = useClusterStore((s) => s.setActiveNamespace)
  const [reason, setReason] = useState("__all")
  const [type, setType] = useState("__all")
  const [refreshKey, setRefreshKey] = useState(0)
  const [inspectTarget, setInspectTarget] = useState<{ name: string; namespace?: string } | null>(null)

  const { data: nsData } = useK8sClusterResources(
    { version: "v1", resource: "namespaces" },
    "namespaces",
  )

  const { data, isLoading, error } = useK8sEvents(
    namespace && namespace !== "__all" ? namespace : undefined,
    refreshKey,
  )

  const rawItems = useMemo(
    () => (data?.items ?? []) as unknown as Record<string, unknown>[],
    [data?.items],
  )

  const allReasons = useMemo(() => {
    const s = new Set<string>()
    rawItems.forEach((item) => {
      const r = item.reason as string | undefined
      if (r) s.add(r)
    })
    return Array.from(s).sort()
  }, [rawItems])

  const allTypes = useMemo(() => {
    const s = new Set<string>()
    rawItems.forEach((item) => {
      const t = item.type as string | undefined
      if (t) s.add(t)
    })
    return Array.from(s).sort()
  }, [rawItems])

  const filtered = useMemo(() => {
    let list = rawItems
    if (namespace !== "__all") {
      list = list.filter((item) => (item.metadata as Record<string, unknown>)?.namespace === namespace)
    }
    if (reason !== "__all") {
      list = list.filter((item) => (item.reason as string) === reason)
    }
    if (type !== "__all") {
      list = list.filter((item) => (item.type as string) === type)
    }
    return list
  }, [rawItems, namespace, reason, type])

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const ta = (a.metadata as Record<string, unknown>)?.creationTimestamp as string ?? ""
      const tb = (b.metadata as Record<string, unknown>)?.creationTimestamp as string ?? ""
      return tb.localeCompare(ta)
    })
  }, [filtered])

  const namespaces = (nsData?.items ?? []).map((ns: { metadata: { name: string } }) => ns.metadata.name).sort()

  const handleNamespaceChange = useCallback((v: string) => {
    setNamespace(v)
    setRefreshKey((k) => k + 1)
  }, [setNamespace])

  const handleReasonChange = useCallback((v: string) => {
    setReason(v)
    setRefreshKey((k) => k + 1)
  }, [])

  const handleTypeChange = useCallback((v: string) => {
    setType(v)
    setRefreshKey((k) => k + 1)
  }, [])

  const columns = [
    { key: "metadata.name", label: "Name" },
    { key: "metadata.namespace", label: "Namespace" },
    {
      key: "type",
      label: "Type",
      render: (v: unknown) => (
        <StatusBadge status={String(v ?? "Unknown")} />
      ),
    },
    { key: "reason", label: "Reason" },
    { key: "message", label: "Message" },
    { key: "source.component", label: "Source" },
    { key: "metadata.creationTimestamp", label: "Age" },
  ]

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        title="Events"
        subtitle={activeCluster ? `${activeCluster.metadata.name} / events` : "No active cluster"}
      />
      <ResourceList
        columns={columns}
        data={sorted}
        isLoading={isLoading}
        error={error}
        namespace={namespace}
        onNamespaceChange={handleNamespaceChange}
        namespaces={namespaces}
        scopeKey={`${namespace}:${reason}:${type}`}
        pageSizeStorageKey="events"
        filterPlaceholder="Filter events..."
        filters={
          <>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Reason:</span>
              <Select value={reason} onValueChange={handleReasonChange}>
                <SelectTrigger className="h-8 w-44" aria-label="Reason">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all">All reasons</SelectItem>
                  {allReasons.map((r) => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Type:</span>
              <Select value={type} onValueChange={handleTypeChange}>
                <SelectTrigger className="h-8 w-36" aria-label="Type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all">All types</SelectItem>
                  {allTypes.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        }
        actions={(item) => {
          const meta = item.metadata as Record<string, string>
          return (
            <InspectResourceButton
              onClick={() => setInspectTarget({ name: meta.name, namespace: meta.namespace })}
            />
          )
        }}
      />
      <ResourceYamlEditDialog
        open={!!inspectTarget}
        onOpenChange={(o) => { if (!o) setInspectTarget(null) }}
        cluster={activeCluster}
        desc={EVENT_DESC}
        name={inspectTarget?.name ?? ""}
        namespace={inspectTarget?.namespace}
        queryKey="events"
        title="Inspect Event YAML"
        readOnly
      />
    </div>
  )
}
