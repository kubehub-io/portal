"use client"

import { useCallback } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { ArrowRight, Bot, Server, X } from "lucide-react"
import { useClusters } from "@/hooks/use-clusters"
import { useSetupPromptStore } from "@/stores/setup-prompt-store"
import { listControlPlaneNodes } from "@/lib/api/control-plane"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

type PromptId = "cluster" | "node"

export function SetupPrompts() {
  const { clusters, activeCluster, isLoading: clustersLoading } = useClusters()

  // Dismissal is scoped to a specific prompt instance and kept in the
  // in-memory setup-prompt store, not component state: a plain boolean
  // would suppress every later prompt for the whole page load (e.g.
  // dismissing "create a cluster" would also hide "add your first node"
  // once the cluster exists), and component state is lost whenever
  // AppShell remounts — which happens on navigation between the
  // /dashboard and /(global) layouts — making a dismissed prompt reappear
  // when switching pages. The store survives soft navigation but is
  // recreated on a full page refresh, so a dismissed prompt stays gone
  // until then.
  const dismissedKeys = useSetupPromptStore((s) => s.dismissedKeys)
  const dismissPrompt = useSetupPromptStore((s) => s.dismiss)

  const nodesQuery = useQuery({
    queryKey: ["setup-prompt-nodes", activeCluster?.metadata.name],
    queryFn: () => listControlPlaneNodes(activeCluster!.metadata.name),
    enabled: !!activeCluster,
    retry: false,
    refetchInterval: 10_000,
  })

  const prompt: PromptId | null = clustersLoading
    ? null
    : clusters.length === 0
      ? "cluster"
      : activeCluster && nodesQuery.isSuccess && nodesQuery.data.length === 0
        ? "node"
        : null

  const dismissalKey =
    prompt === "cluster"
      ? "cluster"
      : prompt === "node"
        ? `node:${activeCluster?.metadata.name ?? ""}`
        : null

  const handleDismiss = useCallback(() => {
    if (dismissalKey) dismissPrompt(dismissalKey)
  }, [dismissalKey, dismissPrompt])

  if (clustersLoading) return null
  if (!prompt) return null
  if (dismissalKey && dismissedKeys.includes(dismissalKey)) return null

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center p-4">
      <Card className="pointer-events-auto w-full max-w-[32rem] border-primary/30 shadow-lg">
        <CardHeader className="flex-row items-start space-y-0 pb-3">
          <div className="flex items-start gap-3">
            <div className="rounded-md bg-primary/10 p-2 text-primary">
              {prompt === "cluster" ? <Server className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
            </div>
            <div>
              <CardTitle className="text-base">
                {prompt === "cluster" ? "Start by creating a cluster" : "Add your first node"}
              </CardTitle>
              <CardDescription className="mt-1">
                {prompt === "cluster"
                  ? "Create a cluster to get a managed control plane ready for your Linux node."
                  : "Open Nodes, then click Add Node to get the onboarding command for your amd64 or arm64 Linux machine."}
              </CardDescription>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto h-7 w-7 shrink-0 text-muted-foreground"
            onClick={handleDismiss}
            aria-label="Dismiss"
            title="Dismiss"
          >
            <X className="h-4 w-4" />
            <span className="sr-only">Dismiss</span>
          </Button>
        </CardHeader>

        <CardContent className="pt-0">
          <div className="flex justify-end">
            <Button
              asChild
              onClick={handleDismiss}
            >
              {prompt === "cluster" ? (
                <Link href="/dashboard/clusters?create=1">Create Cluster <ArrowRight className="h-4 w-4" /></Link>
              ) : (
                <Link href="/dashboard/nodes?addNode=1">Add Node <ArrowRight className="h-4 w-4" /></Link>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
