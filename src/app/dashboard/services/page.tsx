"use client"

import { StatusBadge } from "@/components/resources/data-table"
import { ResourceList } from "@/components/resources/resource-list"
import { useK8sClusterResources } from "@/hooks/use-k8s-resources"
import { useClusterStore } from "@/stores/cluster-store"
import { useState } from "react"
import { ResourceYamlEditDialog, EditResourceButton } from "@/components/yaml/resource-yaml-edit-dialog"
import { DeleteResourceButton } from "@/components/resources/delete-resource-button"
import { type ResourceDescriptor } from "@/lib/api/k8s-client"
import { ResourcePageHeader } from "@/components/resources/resource-page-header"

const SERVICE_DESC: ResourceDescriptor = { version: "v1", resource: "services" }

export default function ServicesPage() {
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const namespace = useClusterStore((s) => s.activeNamespace)
  const setNamespace = useClusterStore((s) => s.setActiveNamespace)
  const { data: nsData } = useK8sClusterResources({ version: "v1", resource: "namespaces" }, "namespaces")
  const { data, isLoading, error } = useK8sClusterResources({ version: "v1", resource: "services" }, "services")
  const namespaces = (nsData?.items ?? []).map((ns: { metadata: { name: string } }) => ns.metadata.name).sort()
  let items = (data?.items ?? []) as unknown as Record<string, unknown>[]
  if (namespace && namespace !== "__all") {
    items = items.filter((i) => (i.metadata as Record<string, unknown>)?.namespace === namespace)
  }

  const [editTarget, setEditTarget] = useState<{ name: string; namespace?: string } | null>(null)

  const columns = [
    { key: "metadata.name", label: "Name" },
    { key: "metadata.namespace", label: "Namespace" },
    {
      key: "spec.type",
      label: "Type",
      render: (v: unknown) => <StatusBadge status={String(v ?? "ClusterIP")} />,
    },
    { key: "spec.clusterIP", label: "Cluster IP" },
    { key: "spec.ports", label: "Ports" },
    { key: "metadata.creationTimestamp", label: "Age" },
  ]

  return (
    <div className="space-y-6">
      <ResourcePageHeader title="Services" subtitle={activeCluster ? `${activeCluster.metadata.name} / services` : "No active cluster"} />
      <ResourceList
        columns={columns}
        data={items}
        isLoading={isLoading}
        error={error}
        namespace={namespace}
        onNamespaceChange={setNamespace}
        namespaces={namespaces}
        scopeKey={`services:${namespace}`}
        pageSizeStorageKey="services"
        filterPlaceholder="Filter Services..."
        actions={(item) => {
          const meta = item.metadata as Record<string, string>
          return (
            <div className="flex items-center gap-1">
              <EditResourceButton
                onClick={() => setEditTarget({ name: meta.name, namespace: meta.namespace })}
              />
              <DeleteResourceButton
                cluster={activeCluster}
                desc={SERVICE_DESC}
                name={meta.name}
                namespace={meta.namespace}
                kind="Service"
                queryKey="services"
              />
            </div>
          )
        }}
      />

      <ResourceYamlEditDialog
        open={!!editTarget}
        onOpenChange={(o) => { if (!o) setEditTarget(null) }}
        cluster={activeCluster}
        desc={SERVICE_DESC}
        name={editTarget?.name ?? ""}
        namespace={editTarget?.namespace}
        queryKey="services"
        title="Edit Service"
      />
    </div>
  )
}
