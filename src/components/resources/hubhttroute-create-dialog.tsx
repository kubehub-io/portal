"use client"

import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useK8sClusterResources, useK8sNamespaceResources } from "@/hooks/use-k8s-resources"
import { createK8sResource, type ResourceDescriptor } from "@/lib/api/k8s-client"
import { useClusterStore } from "@/stores/cluster-store"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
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

const HUBHTTPROUTE_DESC: ResourceDescriptor = {
  group: "gateway.kubehub.io",
  version: "v1alpha1",
  resource: "hubhttproutes",
}

const NAMESPACES_DESC: ResourceDescriptor = { version: "v1", resource: "namespaces" }
const SERVICES_DESC: ResourceDescriptor = { version: "v1", resource: "services" }

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

interface PortOption {
  port: string
  name: string
}

/** Ports a Service exposes, as selectable options. */
function portsOf(service: Record<string, unknown> | undefined): PortOption[] {
  const ports = asRecord(service?.spec)?.ports
  if (!Array.isArray(ports)) return []
  return ports.flatMap((entry) => {
    const port = asRecord(entry)
    if (!port || port.port === undefined) return []
    return [{ port: String(port.port), name: asString(port.name) ?? String(port.port) }]
  })
}

export function HubHttpRouteCreateDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const activeNamespace = useClusterStore((s) => s.activeNamespace)
  const qc = useQueryClient()

  // ── Namespaces (cluster-scoped) ──
  const { data: nsData } = useK8sClusterResources(NAMESPACES_DESC, "create-namespaces")
  const namespaces = (nsData?.items ?? [])
    .map((n: Record<string, unknown>) => asRecord(n.metadata)?.name)
    .filter(Boolean)
    .sort() as string[]

  const [selectedNamespace, setSelectedNamespace] = useState(
    activeNamespace && activeNamespace !== "__all" ? activeNamespace : ""
  )

  // ── Services (namespace-scoped, depends on namespace) ──
  const { data: svcData } = useK8sNamespaceResources(
    selectedNamespace,
    SERVICES_DESC,
    "create-services"
  )
  const services = (svcData?.items ?? [])
    .map((s: Record<string, unknown>) => asRecord(s.metadata)?.name)
    .filter(Boolean)
    .sort() as string[]

  const [serviceName, setServiceName] = useState("")
  const service = svcData?.items?.find(
    (s: Record<string, unknown>) => asRecord(s.metadata)?.name === serviceName
  )
  const portOptions = portsOf(service as Record<string, unknown> | undefined)
  const [port, setPort] = useState("")

  // ── Name (defaults to service name, overridable) ──
  const [rawName, setRawName] = useState("")
  const [nameUserEdited, setNameUserEdited] = useState(false)
  const name = nameUserEdited ? rawName : serviceName

  // ── Submission ──
  const [error, setError] = useState("")

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!activeCluster) throw new Error("No active cluster")
      if (!selectedNamespace) throw new Error("No namespace selected")
      if (!serviceName) throw new Error("No service selected")
      if (!port) throw new Error("No port selected")
      if (!name) throw new Error("No name")

      const backendPort = Number(port)

      const body = {
        apiVersion: "gateway.kubehub.io/v1alpha1",
        kind: "HubHttpRoute",
        metadata: {
          name,
          namespace: selectedNamespace,
        },
        spec: {
          rules: [
            {
              matches: [
                {
                  path: {
                    type: "PathPrefix",
                    value: "/",
                  },
                },
              ],
              backendRefs: [
                {
                  name: serviceName,
                  port: backendPort,
                  kind: "Service",
                  group: "",
                },
              ],
            },
          ],
        },
      }

      return createK8sResource<Record<string, unknown>>(
        activeCluster,
        selectedNamespace,
        HUBHTTPROUTE_DESC,
        body
      )
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hubhttproutes"] })
      onOpenChange(false)
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Failed to create HubHttpRoute")
    },
  })

  const isSubmitDisabled =
    createMutation.isPending ||
    !selectedNamespace ||
    !serviceName ||
    !port ||
    !name

  const handleSubmit = async () => {
    setError("")
    await createMutation.mutateAsync()
  }

  if (!open) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create HubHttpRoute</DialogTitle>
          <DialogDescription>
            Route traffic to a Service.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-4">
          {/* Namespace */}
          <div className="space-y-2">
            <Label htmlFor="namespace">Namespace</Label>
            <Select
              value={selectedNamespace}
              onValueChange={(val) => {
                setSelectedNamespace(val)
                setServiceName("")
                setPort("")
                setRawName("")
                setNameUserEdited(false)
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a namespace" />
              </SelectTrigger>
              <SelectContent>
                {namespaces.map((ns) => (
                  <SelectItem key={ns} value={ns}>
                    {ns}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!selectedNamespace && namespaces.length > 0 && (
              <p className="text-xs text-muted-foreground">Select a namespace</p>
            )}
            {namespaces.length === 0 && (
              <p className="text-xs text-muted-foreground">No namespaces found</p>
            )}
          </div>

          {/* Service */}
          <div className="space-y-2">
            <Label htmlFor="service">Service</Label>
            <Select
              value={serviceName}
              onValueChange={(val) => {
                setServiceName(val)
                setRawName(val)
                setNameUserEdited(false)
                // Auto-select the port when the Service exposes only one.
                const ports = portsOf(
                  svcData?.items?.find(
                    (s: Record<string, unknown>) => asRecord(s.metadata)?.name === val
                  ) as Record<string, unknown> | undefined
                )
                setPort(ports.length === 1 ? ports[0].port : "")
              }}
              disabled={!selectedNamespace}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a service" />
              </SelectTrigger>
              <SelectContent>
                {services.map((svc) => (
                  <SelectItem key={svc} value={svc}>
                    {svc}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!selectedNamespace && (
              <p className="text-xs text-muted-foreground">Select a namespace first</p>
            )}
            {selectedNamespace && services.length === 0 && (
              <p className="text-xs text-muted-foreground">No services in this namespace</p>
            )}
          </div>

          {/* Name */}
          <div className="space-y-2">
            <Label htmlFor="name">Name</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => {
                setRawName(e.target.value)
                setNameUserEdited(true)
              }}
              placeholder="Defaults to service name"
            />
            <p className="text-xs text-muted-foreground">
              Defaults to the service name. You can override it.
            </p>
          </div>

          {/* Port */}
          <div className="space-y-2">
            <Label htmlFor="port">Port</Label>
            <Select
              value={port}
              onValueChange={setPort}
              disabled={!service || portOptions.length === 0}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a port" />
              </SelectTrigger>
              <SelectContent>
                {portOptions.map((p) => (
                  <SelectItem key={p.port} value={p.port}>
                    {p.name} ({p.port})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!service && selectedNamespace && (
              <p className="text-xs text-muted-foreground">Select a service first</p>
            )}
            {service && portOptions.length === 0 && (
              <p className="text-xs text-muted-foreground">No ports found on this service</p>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isSubmitDisabled}
            className="w-full"
          >
            {createMutation.isPending ? "Creating..." : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
