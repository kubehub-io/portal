"use client"

import { Suspense, useCallback, useMemo } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { YamlApplyDialog } from "@/components/deeplink/yaml-apply-dialog"
import { useAPIDiscovery } from "@/hooks/use-api-discovery"
import { decodeBase64Content } from "@/lib/deeplink-content"
import { applyYamlDocuments, parseYamlDocuments } from "@/lib/yaml-apply"
import { useClusterStore } from "@/stores/cluster-store"

function YamlApplyContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const activeCluster = useClusterStore((s) => s.activeCluster)
  // API discovery runs in the background while the user reviews the YAML, so
  // resource types (including CRDs) resolve correctly once they approve.
  const discoveryQuery = useAPIDiscovery()

  const encoded = searchParams.get("content")
  const content = useMemo(() => decodeBase64Content(encoded), [encoded])

  const handleClose = useCallback(() => {
    router.replace("/dashboard")
  }, [router])

  const handleApply = useCallback(async () => {
    if (!activeCluster) throw new Error("No active cluster is selected")
    if (content === null) throw new Error("This YAML link is invalid")
    return applyYamlDocuments({
      cluster: activeCluster,
      docs: parseYamlDocuments(content),
      discovery: discoveryQuery.data,
      invalidate: (resource) => {
        void queryClient.invalidateQueries({ queryKey: [resource] })
      },
    })
  }, [activeCluster, content, discoveryQuery.data, queryClient])

  if (encoded !== null && content === null) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Apply YAML</h2>
          <p className="text-muted-foreground">
            This link does not contain valid base64-encoded YAML. Ask whoever sent it for a new
            link.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard">Go to dashboard</Link>
        </Button>
      </div>
    )
  }

  if (!encoded) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Apply YAML</h2>
          <p className="text-muted-foreground">
            This link is missing its content parameter. Open the link provided by the requesting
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
    <>
      <div className="space-y-2">
        <h2 className="text-2xl font-bold tracking-tight">Apply YAML</h2>
        <p className="text-muted-foreground">
          {activeCluster
            ? `${activeCluster.metadata.name} / review YAML from link`
            : "Review the YAML from this link to continue."}
        </p>
      </div>
      <YamlApplyDialog
        content={content ?? ""}
        clusterName={activeCluster?.metadata.name}
        discoveryLoading={discoveryQuery.isLoading}
        open
        onApply={handleApply}
        onClose={handleClose}
      />
    </>
  )
}

export default function YamlApplyPage() {
  return (
    <Suspense fallback={null}>
      <YamlApplyContent />
    </Suspense>
  )
}
