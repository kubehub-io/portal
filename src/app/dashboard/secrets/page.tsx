"use client"

import { StatusBadge } from "@/components/resources/data-table"
import { ResourceList } from "@/components/resources/resource-list"
import { DeleteResourceButton } from "@/components/resources/delete-resource-button"
import { useK8sClusterResources } from "@/hooks/use-k8s-resources"
import { useClusterStore } from "@/stores/cluster-store"
import { type ResourceDescriptor } from "@/lib/api/k8s-client"
import { ResourcePageHeader } from "@/components/resources/resource-page-header"

const SECRET_DESC: ResourceDescriptor = { version: "v1", resource: "secrets" }

export default function SecretsPage() {
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const namespace = useClusterStore((s) => s.activeNamespace)
  const setNamespace = useClusterStore((s) => s.setActiveNamespace)
  const { data: nsData } = useK8sClusterResources({ version: "v1", resource: "namespaces" }, "namespaces")
  const { data, isLoading, error } = useK8sClusterResources({ version: "v1", resource: "secrets" }, "secrets")
  const namespaces = (nsData?.items ?? []).map((ns: { metadata: { name: string } }) => ns.metadata.name).sort()
  let items = (data?.items ?? []) as unknown as Record<string, unknown>[]
  if (namespace && namespace !== "__all") {
    items = items.filter((i) => (i.metadata as Record<string, unknown>)?.namespace === namespace)
  }

  const columns = [
    { key: "metadata.name", label: "Name" },
    { key: "metadata.namespace", label: "Namespace" },
    {
      key: "type",
      label: "Type",
      render: (v: unknown) => <StatusBadge status={String(v ?? "Opaque")} />,
    },
    {
      key: "data",
      label: "Keys",
      render: (v: unknown) => {
        const data = v as Record<string, string> | undefined
        return <span className="text-xs">{data ? Object.keys(data).join(", ") : "-"}</span>
      },
    },
    { key: "metadata.creationTimestamp", label: "Age" },
  ]

  return (
    <div className="space-y-6">
      <ResourcePageHeader title="Secrets" subtitle={activeCluster ? `${activeCluster.metadata.name} / secrets` : "No active cluster"} />
      <ResourceList
        columns={columns}
        data={items}
        isLoading={isLoading}
        error={error}
        namespace={namespace}
        onNamespaceChange={setNamespace}
        namespaces={namespaces}
        scopeKey={`secrets:${namespace}`}
        pageSizeStorageKey="secrets"
        filterPlaceholder="Filter Secrets..."
        actions={(item) => {
          const meta = item.metadata as Record<string, string>
          return (
            <DeleteResourceButton
              cluster={activeCluster}
              desc={SECRET_DESC}
              name={meta.name}
              namespace={meta.namespace}
              kind="Secret"
              queryKey="secrets"
            />
          )
        }}
      />
    </div>
  )
}
