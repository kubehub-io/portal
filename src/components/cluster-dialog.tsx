"use client"

import { useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useCreateCluster } from "@/hooks/use-clusters"
import { getMetadata, getClusterETag, updateCluster } from "@/lib/api/control-plane"
import type { Cluster } from "@/stores/cluster-store"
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

interface ClusterDialogProps {
  mode: "create" | "edit"
  open: boolean
  onOpenChange: (open: boolean) => void
  cluster?: Cluster
}

export function ClusterDialog({ mode, open, onOpenChange, cluster }: ClusterDialogProps) {
  const createCluster = useCreateCluster()
  const queryClient = useQueryClient()

  const [name, setName] = useState("")
  const [region, setRegion] = useState("us-east-1")
  const [storageProfile, setStorageProfile] = useState(mode === "edit" && cluster ? cluster.spec.storageProfile?.backend ?? "none" : "local-path-provisioner")
  const [monitoringEnabled, setMonitoringEnabled] = useState(mode === "edit" && cluster ? cluster.spec.monitoringProfile?.enabled === true : false)
  const [podCIDR, setPodCIDR] = useState(mode === "edit" && cluster ? cluster.spec.network?.podCIDR ?? "" : "")
  const [serviceCIDR, setServiceCIDR] = useState(mode === "edit" && cluster ? cluster.spec.network?.serviceCIDR ?? "" : "")
  const [kubeDNSServiceIP, setKubeDNSServiceIP] = useState(mode === "edit" && cluster ? cluster.spec.network?.kubeDNSServiceIP ?? "" : "")
  const [cni, setCni] = useState(mode === "edit" && cluster ? cluster.spec.network?.cni ?? "cilium" : "cilium")
  const [cnpgEnabled, setCnpgEnabled] = useState(mode === "edit" && cluster ? cluster.spec.managedControllerProfile?.enabledControllers?.includes("cnpg") === true : false)
  const [agentSandboxEnabled, setAgentSandboxEnabled] = useState(mode === "edit" && cluster ? cluster.spec.managedControllerProfile?.enabledControllers?.includes("agent-sandbox") === true : false)
  const [valkeyEnabled, setValkeyEnabled] = useState(mode === "edit" && cluster ? cluster.spec.managedControllerProfile?.enabledControllers?.includes("valkey") === true : false)
  const [certManagerEnabled, setCertManagerEnabled] = useState(mode === "edit" && cluster ? cluster.spec.managedControllerProfile?.enabledControllers?.includes("cert-manager") === true : false)
  const [agentProfileEnabled, setAgentProfileEnabled] = useState(mode === "edit" && cluster ? cluster.spec.agentProfile?.enabled === true : false)
  // Only write agentProfile on update when the user changed it; an untouched
  // checkbox backed by stale data must not overwrite the stored value.
  const [agentProfileTouched, setAgentProfileTouched] = useState(false)
  const [error, setError] = useState("")

  const { data: metadata } = useQuery({
    queryKey: ["metadata"],
    queryFn: getMetadata,
    enabled: open && mode === "create",
    staleTime: 5 * 60 * 1000,
  })

  const handleSubmit = async () => {
    setError("")
    const enabledControllers = [
      "clustersettings",
      // FluxCD is always on, matching its always-on sidebar group.
      "fluxcd",
      ...(cnpgEnabled ? ["cnpg"] : []),
      ...(agentSandboxEnabled ? ["agent-sandbox"] : []),
      ...(valkeyEnabled ? ["valkey"] : []),
      ...(certManagerEnabled ? ["cert-manager"] : []),
    ]
    try {
      if (mode === "create") {
        const availableRegions = metadata?.regions ?? []
        const selectedRegion = availableRegions.length === 1 ? availableRegions[0] : region
        await createCluster.mutateAsync({
          metadata: { name },
          spec: {
            region: selectedRegion,
            network: {
              podCIDR: podCIDR || undefined,
              serviceCIDR: serviceCIDR || undefined,
              kubeDNSServiceIP: kubeDNSServiceIP || undefined,
              cni,
            },
            storageProfile: { backend: storageProfile === "none" ? "" : storageProfile },
            monitoringProfile: { enabled: monitoringEnabled },
            managedControllerProfile: { enabledControllers },
            agentProfile: { enabled: agentProfileEnabled },
          },
        })
        onOpenChange(false)
      } else if (cluster) {
        const { cluster: current, etag } = await getClusterETag(cluster.metadata.name)
        await updateCluster(cluster.metadata.name, {
          metadata: { name: cluster.metadata.name },
          spec: {
            ...current.spec,
            storageProfile: { backend: storageProfile === "none" ? "" : storageProfile },
            monitoringProfile: { enabled: monitoringEnabled },
            managedControllerProfile: { enabledControllers },
            agentProfile: agentProfileTouched
              ? { enabled: agentProfileEnabled }
              : current.spec.agentProfile,
          },
        }, etag)
        queryClient.invalidateQueries({ queryKey: ["clusters"] })
        onOpenChange(false)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : mode === "create" ? "Failed to create cluster" : "Failed to update cluster")
    }
  }

  const isSubmitDisabled = mode === "create" ? createCluster.isPending || !name : false
  const isSubmitPending = mode === "create" ? createCluster.isPending : false

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Create Cluster" : `Cluster Settings — ${cluster?.metadata.name}`}</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="general" className="mt-2">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="network">Network</TabsTrigger>
            <TabsTrigger value="storage">Storage</TabsTrigger>
            <TabsTrigger value="platform">Platform</TabsTrigger>
          </TabsList>

          <TabsContent value="general" className="space-y-4 pt-4">
            {mode === "create" && (
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="my-cluster" />
              </div>
            )}
            {mode === "create" ? (metadata?.regions?.length ?? 0) > 1 ? (
              <div className="space-y-2">
                <Label htmlFor="region">Region</Label>
                <Select
                  value={metadata?.regions.includes(region) ? region : metadata?.regions[0]}
                  onValueChange={setRegion}
                >
                  <SelectTrigger id="region"><SelectValue placeholder="Select a region" /></SelectTrigger>
                  <SelectContent>
                    {metadata?.regions.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : null : (
              <div className="space-y-2">
                <Label>Region</Label>
                <div className="rounded-md bg-muted px-3 py-2 text-sm">{cluster?.spec.region ?? "-"}</div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="network" className="space-y-4 pt-4">
            {mode === "edit" && (
              <p className="text-xs text-muted-foreground">Network settings cannot be modified after cluster creation.</p>
            )}
            {mode === "create" ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="podCIDR">Pod CIDR</Label>
                  <Input id="podCIDR" value={podCIDR} onChange={(e) => setPodCIDR(e.target.value)} placeholder="10.10.0.0/16" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="serviceCIDR">Service CIDR</Label>
                  <Input id="serviceCIDR" value={serviceCIDR} onChange={(e) => setServiceCIDR(e.target.value)} placeholder="10.20.0.0/16" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kubeDNSServiceIP">Kube DNS Service IP</Label>
                  <Input id="kubeDNSServiceIP" value={kubeDNSServiceIP} onChange={(e) => setKubeDNSServiceIP(e.target.value)} placeholder="10.20.0.10" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cni">CNI</Label>
                  <Select value={cni} onValueChange={setCni}>
                    <SelectTrigger id="cni">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cilium">Cilium</SelectItem>
                      <SelectItem value="flannel">Flannel</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Node Physical CIDR</Label>
                  <div className="rounded-md bg-muted px-3 py-2 text-sm">{cluster?.spec.network?.nodePhysicalCIDR ?? "-"}</div>
                </div>
                <div className="space-y-2">
                  <Label>Pod CIDR</Label>
                  <div className="rounded-md bg-muted px-3 py-2 text-sm">{cluster?.spec.network?.podCIDR ?? "-"}</div>
                </div>
                <div className="space-y-2">
                  <Label>Service CIDR</Label>
                  <div className="rounded-md bg-muted px-3 py-2 text-sm">{cluster?.spec.network?.serviceCIDR ?? "-"}</div>
                </div>
                <div className="space-y-2">
                  <Label>Kube DNS Service IP</Label>
                  <div className="rounded-md bg-muted px-3 py-2 text-sm">{cluster?.spec.network?.kubeDNSServiceIP ?? "-"}</div>
                </div>
                <div className="space-y-2">
                  <Label>CNI</Label>
                  <div className="rounded-md bg-muted px-3 py-2 text-sm">{cluster?.spec.network?.cni ?? "cilium"}</div>
                </div>
              </>
            )}
          </TabsContent>

          <TabsContent value="storage" className="space-y-4 pt-4">
            <div className="space-y-2">
              <Label htmlFor="storageProfile">Storage provider</Label>
              <Select value={storageProfile} onValueChange={setStorageProfile}>
                <SelectTrigger id="storageProfile">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="local-path-provisioner">Local Path Provisioner</SelectItem>
                  <SelectItem value="longhorn">Longhorn</SelectItem>
                  <SelectItem value="none">None (self-managed)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {storageProfile === "longhorn" && (
              <div className="rounded-md border border-blue-200 bg-blue-50 dark:bg-blue-950/20 px-4 py-3 text-sm text-blue-800 dark:text-blue-200">
                <p className="font-medium">
                  <a href="https://longhorn.io" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                    Longhorn
                  </a>{" "}strongly suggested
                </p>
                <p className="mt-1">Your stateful pod can travel free across nodes, longhorn can handle your pod storage smoothly.</p>
                <p className="mt-1">When you have multiple node and want to migrate a node, just few click on the longhorn UI, you PersistentVolumes get moved, compare to manual copy files.</p>
              </div>
            )}
            {storageProfile === "local-path-provisioner" && (
              <div className="rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
                <p className="font-medium">
                  <a href="https://github.com/rancher/local-path-provisioner" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                    Local Path Provisioner
                  </a>
                </p>
                <p className="mt-1">PersistentVolumes are stored on the local filesystem of a node. Data migration can be significantly harder than with Longhorn when moving workloads or replacing nodes.</p>
              </div>
            )}
            {storageProfile === "none" && (
              <div className="rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
                <p className="font-medium">You need to manage your own Storage provider</p>
                <p className="mt-1">If no Storage provider is configured, pods that require PersistentVolumes will not work, lots of server software in kubernetes ecosystem rely on PersistentVolumes.</p>
              </div>
            )}
          </TabsContent>

          <TabsContent value="platform" className="space-y-5 pt-4">
            <section className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Monitoring
              </h3>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="monitoringEnabled"
                  checked={monitoringEnabled}
                  onCheckedChange={(v) => setMonitoringEnabled(v === true)}
                />
                <Label htmlFor="monitoringEnabled" className="cursor-pointer text-sm">Enable monitoring</Label>
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Managed Operators
              </h3>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="cnpgEnabled"
                  checked={cnpgEnabled}
                  onCheckedChange={(v) => setCnpgEnabled(v === true)}
                />
                <Label htmlFor="cnpgEnabled" className="cursor-pointer text-sm">
                  <a href="https://cloudnative-pg.io/" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                    CloudNative PG
                  </a>{" "}
                  <Badge variant="warning" className="ml-1 align-middle text-[10px]">Beta</Badge>
                  — manages PostgreSQL servers, databases, and roles.
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="agentSandboxEnabled"
                  checked={agentSandboxEnabled}
                  onCheckedChange={(v) => {
                    const enabled = v === true
                    setAgentSandboxEnabled(enabled)
                    // Agent profile runs on the sandbox operator; keep them consistent.
                    if (!enabled) {
                      setAgentProfileEnabled(false)
                      setAgentProfileTouched(true)
                    }
                  }}
                />
                <Label htmlFor="agentSandboxEnabled" className="cursor-pointer text-sm">
                  <a href="https://github.com/kubernetes-sigs/agent-sandbox" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                    Agent Sandbox
                  </a>{" "}
                  <Badge variant="warning" className="ml-1 align-middle text-[10px]">Beta</Badge>
                  — provides sandboxed environments for agents.
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="valkeyEnabled"
                  checked={valkeyEnabled}
                  onCheckedChange={(v) => setValkeyEnabled(v === true)}
                />
                <Label htmlFor="valkeyEnabled" className="cursor-pointer text-sm">
                  <a href="https://valkey.io/" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                    Valkey
                  </a>{" "}
                  <Badge variant="warning" className="ml-1 align-middle text-[10px]">Beta</Badge>
                  — high-performance in-memory key/value data store.
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="certManagerEnabled"
                  checked={certManagerEnabled}
                  onCheckedChange={(v) => setCertManagerEnabled(v === true)}
                />
                <Label htmlFor="certManagerEnabled" className="cursor-pointer text-sm">
                  <a href="https://cert-manager.io/" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                    cert-manager
                  </a>{" "}
                  <Badge variant="warning" className="ml-1 align-middle text-[10px]">Beta</Badge>
                  — issues and renews TLS certificates.
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="fluxcdEnabled" checked disabled />
                <Label htmlFor="fluxcdEnabled" className="cursor-pointer text-sm">
                  <a href="https://fluxcd.io/" target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">
                    FluxCD
                  </a>
                  {" "}— GitOps toolkit. Always enabled.
                </Label>
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Agent Profile
              </h3>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="agentProfileEnabled"
                  checked={agentProfileEnabled}
                  disabled={!agentSandboxEnabled}
                  onCheckedChange={(v) => {
                    setAgentProfileEnabled(v === true)
                    setAgentProfileTouched(true)
                  }}
                />
                <Label
                  htmlFor="agentProfileEnabled"
                  className={cn("cursor-pointer text-sm", !agentSandboxEnabled && "text-muted-foreground")}
                >
                  Enabled
                </Label>
              </div>
              {!agentSandboxEnabled && (
                <p className="text-xs text-muted-foreground">
                  Requires the Agent Sandbox operator above.
                </p>
              )}
            </section>
          </TabsContent>
        </Tabs>

        {error && (
          <div className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</div>
        )}

        {mode === "edit" ? (
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={handleSubmit}>Save</Button>
          </DialogFooter>
        ) : (
          <Button onClick={handleSubmit} disabled={isSubmitDisabled} className="w-full">
            {isSubmitPending ? "Creating..." : "Create"}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}
