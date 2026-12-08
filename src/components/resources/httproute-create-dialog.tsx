"use client"

import { useMemo, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useAPIDiscovery } from "@/hooks/use-api-discovery"
import { useK8sClusterResources, useK8sNamespaceResources } from "@/hooks/use-k8s-resources"
import { createK8sResource, type ResourceDescriptor } from "@/lib/api/k8s-client"
import {
  GATEWAY_API_GROUP,
  autoHostname,
  buildParentRef,
  computeGatewayListeners,
  descriptorForKind,
  hostnameConflictExists,
} from "@/lib/gateway-listeners"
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

const NAMESPACES_DESC: ResourceDescriptor = { version: "v1", resource: "namespaces" }
const SERVICES_DESC: ResourceDescriptor = { version: "v1", resource: "services" }

/** Gateways and ListenerSets live in kube-system, whatever the route's namespace. */
const GATEWAY_NAMESPACE = "kube-system"

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

export function HttpRouteCreateDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const activeCluster = useClusterStore((s) => s.activeCluster)
  const activeNamespace = useClusterStore((s) => s.activeNamespace)
  const qc = useQueryClient()

  // Gateway API kinds (Gateway, ListenerSet, HTTPRoute) are resolved from
  // discovery so the served version is used instead of a hardcoded guess.
  const { data: discovery } = useAPIDiscovery()
  const gatewayDesc = useMemo(
    () =>
      descriptorForKind(discovery, "Gateway", {
        group: GATEWAY_API_GROUP,
        version: "v1",
        resource: "gateways",
      }),
    [discovery],
  )
  const listenerSetDesc = useMemo(
    () =>
      descriptorForKind(discovery, "ListenerSet", {
        group: GATEWAY_API_GROUP,
        version: "v1",
        resource: "listenersets",
      }),
    [discovery],
  )
  const httpRouteDesc = useMemo(
    () =>
      descriptorForKind(discovery, "HTTPRoute", {
        group: GATEWAY_API_GROUP,
        version: "v1",
        resource: "httproutes",
      }),
    [discovery],
  )

  // ── Namespaces (cluster-scoped) ──
  const { data: nsData } = useK8sClusterResources(NAMESPACES_DESC, "create-httproute-namespaces")
  const namespaces = (nsData?.items ?? [])
    .map((n: Record<string, unknown>) => asRecord(n.metadata)?.name)
    .filter(Boolean)
    .sort() as string[]

  const [selectedNamespace, setSelectedNamespace] = useState(
    activeNamespace && activeNamespace !== "__all" ? activeNamespace : "",
  )

  // ── Services (namespace-scoped, depends on namespace) ──
  const { data: svcData } = useK8sNamespaceResources(
    selectedNamespace,
    SERVICES_DESC,
    "create-httproute-services",
  )
  const services = (svcData?.items ?? [])
    .map((s: Record<string, unknown>) => asRecord(s.metadata)?.name)
    .filter(Boolean)
    .sort() as string[]

  const [serviceName, setServiceName] = useState("")
  const service = svcData?.items?.find(
    (s: Record<string, unknown>) => asRecord(s.metadata)?.name === serviceName,
  )
  const serviceSpec = asRecord(service?.spec)
  const portOptions = serviceSpec?.ports
    ? (serviceSpec.ports as Record<string, unknown>[]).map((p) => ({
        port: String(p.port),
        name: asString(p.name) ?? String(p.port),
      }))
    : []
  const [port, setPort] = useState("")

  // ── Name (defaults to service name, overridable) ──
  const [rawName, setRawName] = useState("")
  const [nameUserEdited, setNameUserEdited] = useState(false)
  const name = nameUserEdited ? rawName : serviceName

  // ── Listeners from kube-system (Gateway + ListenerSet) ──
  const { data: gwData } = useK8sNamespaceResources(
    GATEWAY_NAMESPACE,
    gatewayDesc,
    "create-httproute-gateways",
  )
  const { data: lsData } = useK8sNamespaceResources(
    GATEWAY_NAMESPACE,
    listenerSetDesc,
    "create-httproute-listenersets",
  )
  const listenerOptions = useMemo(() => {
    const gateways = (gwData?.items ?? []) as Record<string, unknown>[]
    const listenerSets = (lsData?.items ?? []) as Record<string, unknown>[]
    return computeGatewayListeners(gateways, listenerSets)
  }, [gwData, lsData])

  // No explicit pick yet → fall back to the preferred (first) listener, which
  // computeGatewayListeners sorts internal-exposure first.
  const [selectedListenerId, setSelectedListenerId] = useState("")
  const listener =
    listenerOptions.find((option) => option.id === selectedListenerId) ?? listenerOptions[0] ?? null

  // ── Hostname (auto-populated from listener + name, overridable) ──
  const [rawHostname, setRawHostname] = useState("")
  const [hostnameUserEdited, setHostnameUserEdited] = useState(false)
  const hostname = useMemo(() => {
    if (hostnameUserEdited) return rawHostname
    return listener ? autoHostname(listener, name) : ""
  }, [hostnameUserEdited, rawHostname, listener, name])

  // ── Hostname conflict detection (any existing HTTPRoute) ──
  const { data: httpRouteData } = useK8sClusterResources(httpRouteDesc, "create-httproutes-all")
  const hostnameConflict = useMemo(
    () =>
      hostnameConflictExists(
        (httpRouteData?.items ?? []) as Record<string, unknown>[],
        hostname,
      ),
    [hostname, httpRouteData],
  )

  // ── Submission ──
  const [error, setError] = useState("")

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!activeCluster) throw new Error("No active cluster")
      if (!selectedNamespace) throw new Error("No namespace selected")
      if (!serviceName) throw new Error("No service selected")
      if (!port) throw new Error("No port selected")
      if (!name) throw new Error("No name")
      if (!listener) throw new Error("No listener selected")
      if (!hostname) throw new Error("No hostname")

      const backendPort = Number(port)

      const body = {
        apiVersion: `${httpRouteDesc.group}/${httpRouteDesc.version}`,
        kind: "HTTPRoute",
        metadata: {
          name,
          namespace: selectedNamespace,
        },
        spec: {
          parentRefs: [buildParentRef(listener)],
          hostnames: [hostname],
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
        httpRouteDesc,
        body,
      )
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["httproutes"] })
      onOpenChange(false)
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Failed to create HTTPRoute")
    },
  })

  const isSubmitDisabled =
    createMutation.isPending ||
    !selectedNamespace ||
    !serviceName ||
    !port ||
    !name ||
    !listener ||
    !hostname

  const handleSubmit = async () => {
    setError("")
    await createMutation.mutateAsync()
  }

  if (!open) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create HttpRoute</DialogTitle>
          <DialogDescription>
            Attach a Service to a Gateway listener.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-4">
          {/* Namespace */}
          <div className="space-y-2">
            <Label htmlFor="httproute-namespace">Namespace</Label>
            <Select
              value={selectedNamespace}
              onValueChange={(val) => {
                setSelectedNamespace(val)
                setServiceName("")
                setPort("")
                setRawName("")
                setNameUserEdited(false)
                setRawHostname("")
                setHostnameUserEdited(false)
              }}
            >
              <SelectTrigger id="httproute-namespace">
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
            <Label htmlFor="httproute-service">Service</Label>
            <Select
              value={serviceName}
              onValueChange={(val) => {
                setServiceName(val)
                setPort("")
                setRawName(val)
                setNameUserEdited(false)
              }}
              disabled={!selectedNamespace}
            >
              <SelectTrigger id="httproute-service">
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
            <Label htmlFor="httproute-name">Name</Label>
            <Input
              id="httproute-name"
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
            <Label htmlFor="httproute-port">Port</Label>
            <Select
              value={port}
              onValueChange={setPort}
              disabled={!service || portOptions.length === 0}
            >
              <SelectTrigger id="httproute-port">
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

          {/* Listener */}
          <div className="space-y-2">
            <Label htmlFor="httproute-listener">Listener</Label>
            <Select
              value={listener?.id ?? ""}
              onValueChange={(val) => {
                setSelectedListenerId(val)
                setRawHostname("")
                setHostnameUserEdited(false)
              }}
              disabled={listenerOptions.length === 0}
            >
              <SelectTrigger id="httproute-listener">
                <SelectValue placeholder="Select a listener" />
              </SelectTrigger>
              <SelectContent>
                {listenerOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.sourceKind} {option.sourceName} · {option.listenerName} ·{" "}
                    {option.hostname || "(no hostname)"} · {option.exposure}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {listenerOptions.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No ready listeners found in kube-system
              </p>
            ) : listener ? (
              <p className="text-xs text-muted-foreground">
                {listener.protocol}:{listener.port} via {listener.sourceKind}{" "}
                {listener.sourceName}
                {listener.sourceNamespace ? ` (${listener.sourceNamespace})` : ""} — internal
                exposure is preferred, but any listener can be picked.
              </p>
            ) : null}
          </div>

          {/* Hostname */}
          <div className="space-y-2">
            <Label htmlFor="httproute-hostname">Hostname</Label>
            <Input
              id="httproute-hostname"
              value={hostname}
              onChange={(e) => {
                setRawHostname(e.target.value)
                setHostnameUserEdited(true)
              }}
              placeholder="Auto-populated from the listener"
            />
            {hostnameConflict && (
              <p className="text-xs text-destructive">
                Hostname {`"${hostname}"`} is already used by another HTTPRoute
              </p>
            )}
            {!hostname && listener && !listener.hostname && (
              <p className="text-xs text-muted-foreground">
                This listener has no hostname — enter one for the route.
              </p>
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
