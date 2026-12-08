"use client"

import { Plus } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { ResourceList } from "@/components/resources/resource-list"
import { HttpRouteConditions, HttpRouteRules } from "@/components/resources/http-route-details"
import { HostnameList } from "@/components/resources/hostname-list"
import { HttpRouteCreateDialog } from "@/components/resources/httproute-create-dialog"
import { useK8sClusterResources } from "@/hooks/use-k8s-resources"
import { useClusterStore } from "@/stores/cluster-store"
import { ResourceYamlEditDialog, EditResourceButton } from "@/components/yaml/resource-yaml-edit-dialog"
import { DeleteResourceButton } from "@/components/resources/delete-resource-button"
import { ResourcePageHeader } from "@/components/resources/resource-page-header"
import { type ResourceDescriptor } from "@/lib/api/k8s-client"

const HTTPROUTE_DESC: ResourceDescriptor = {
  group: "gateway.networking.k8s.io",
  version: "v1",
  resource: "httproutes",
}

export default function HttpRoutesPage() {
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const namespace = useClusterStore((s) => s.activeNamespace)
  const setNamespace = useClusterStore((s) => s.setActiveNamespace)

  const { data: nsData } = useK8sClusterResources({ version: "v1", resource: "namespaces" }, "namespaces")
  const { data, isLoading, error } = useK8sClusterResources(HTTPROUTE_DESC, "httproutes")

  const namespaces = (nsData?.items ?? []).map((ns: { metadata: { name: string } }) => ns.metadata.name).sort()

  let items = (data?.items ?? []) as unknown as Record<string, unknown>[]
  if (namespace && namespace !== "__all") {
    items = items.filter((i) => (i.metadata as Record<string, unknown>)?.namespace === namespace)
  }

  const [editTarget, setEditTarget] = useState<{ name: string; namespace?: string } | null>(null)
  const [createOpen, setCreateOpen] = useState(false)

  const columns = [
    { key: "metadata.name", label: "Name" },
    { key: "metadata.namespace", label: "Namespace" },
    {
      key: "spec.hostnames",
      label: "Hostname",
      render: (_v: unknown, item: Record<string, unknown>) => {
        const spec = item.spec as { hostnames?: string[] } | undefined
        return <HostnameList names={spec?.hostnames} />
      },
    },
    {
      key: "spec.rules",
      label: "Backend",
      render: (_v: unknown, item: Record<string, unknown>) => <HttpRouteRules route={item} />,
    },
    {
      key: "status.parents",
      label: "Status",
      render: (_v: unknown, item: Record<string, unknown>) => <HttpRouteConditions route={item} />,
    },
    { key: "metadata.creationTimestamp", label: "Age" },
  ]

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        title="HttpRoute"
        subtitle={activeCluster ? `${activeCluster.metadata.name} / httproutes` : "No active cluster"}
        docsHref="https://gateway-api.sigs.k8s.io/api-types/httproute/"
        actions={activeCluster ? (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Create
          </Button>
        ) : undefined}
      />
      <ResourceList
        columns={columns}
        data={items}
        isLoading={isLoading}
        error={error}
        namespace={namespace}
        onNamespaceChange={setNamespace}
        namespaces={namespaces}
        scopeKey={`httproutes:${namespace}`}
        pageSizeStorageKey="httproutes"
        filterPlaceholder="Filter HttpRoutes..."
        actions={(item) => {
          const meta = item.metadata as Record<string, string>
          return (
            <div className="flex items-center gap-1">
              <EditResourceButton
                onClick={() => setEditTarget({ name: meta.name, namespace: meta.namespace })}
              />
              <DeleteResourceButton
                cluster={activeCluster}
                desc={HTTPROUTE_DESC}
                name={meta.name}
                namespace={meta.namespace}
                kind="HTTPRoute"
                queryKey="httproutes"
              />
            </div>
          )
        }}
      />

      <ResourceYamlEditDialog
        open={!!editTarget}
        onOpenChange={(o) => { if (!o) setEditTarget(null) }}
        cluster={activeCluster}
        desc={HTTPROUTE_DESC}
        name={editTarget?.name ?? ""}
        namespace={editTarget?.namespace}
        queryKey="httproutes"
        title="Edit HTTPRoute"
      />

      <HttpRouteCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
    </div>
  )
}
