import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import NodesPage from "./page"

interface CpNodeFixture {
  metadata: { name: string; etag: string }
  spec: { os: string; arch: string; meta: { ipv4: string } }
  status: { ready: boolean }
}

interface K8sNodeFixture {
  metadata: { name: string; uid: string }
  spec: { podCIDR: string }
  status: { conditions: { type: string; status: string; lastHeartbeatTime: string }[] }
}

function cpNode(name: string, ipv4: string): CpNodeFixture {
  return {
    metadata: { name, etag: `etag-${name}` },
    spec: { os: "Ubuntu", arch: "amd64", meta: { ipv4 } },
    status: { ready: true },
  }
}

function k8sNode(name: string, uid: string): K8sNodeFixture {
  return {
    metadata: { name, uid },
    spec: { podCIDR: "10.42.0.0/24" },
    status: {
      conditions: [{ type: "Ready", status: "True", lastHeartbeatTime: new Date().toISOString() }],
    },
  }
}

const mocks = vi.hoisted(() => ({
  cpNodes: [] as unknown[],
  k8sNodes: [] as unknown[],
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}))

vi.mock("@/stores/cluster-store", () => ({
  useClusterStore: (selector: (s: unknown) => unknown) =>
    selector({
      activeCluster: {
        metadata: { name: "demo-cluster" },
        status: { publicDns: "demo.example.com", state: "Running" },
        spec: {},
      },
    }),
}))

vi.mock("@/lib/api/control-plane", () => ({
  listControlPlaneNodes: vi.fn(async () => mocks.cpNodes),
  deleteNode: vi.fn(async () => {}),
}))

vi.mock("@/lib/api/k8s-client", () => ({
  listClusterScopedResources: vi.fn(async () => ({ items: mocks.k8sNodes })),
  deleteK8sResource: vi.fn(async () => {}),
}))

vi.mock("@/hooks/use-node-join-token", () => ({
  useNodeJoinToken: () => ({
    token: null,
    secondsRemaining: null,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
}))

vi.mock("@/hooks/use-node-reconcile-token", () => ({
  useNodeReconcileToken: () => ({
    token: null,
    secondsRemaining: null,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
}))

vi.mock("@/components/yaml/resource-yaml-edit-dialog", () => ({
  ResourceYamlEditDialog: () => null,
  InspectResourceButton: ({ onClick }: { onClick: () => void }) => (
    <button type="button" aria-label="Inspect" onClick={onClick} />
  ),
}))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  mocks.cpNodes = [cpNode("node-01", "10.0.0.11"), cpNode("node-02", "10.0.0.12")]
  mocks.k8sNodes = [k8sNode("node-01", "uid-1"), k8sNode("node-02", "uid-2")]
})

describe("NodesPage reconcile action", () => {
  it("shows a Reconcile button for every control-plane node", async () => {
    render(<NodesPage />, { wrapper })

    expect(await screen.findByRole("button", { name: "Reconcile node node-01" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Reconcile node node-02" })).toBeInTheDocument()
  })

  it("merges a control-plane node registered under a mixed-case hostname with its lower-cased Kubernetes node", async () => {
    // The CLI registers the raw hostname ("Node-02"); the kubelet
    // canonicalizes the Kubernetes node name to lower case ("node-02").
    mocks.cpNodes = [cpNode("node-01", "10.0.0.11"), cpNode("Node-02", "10.0.0.12")]

    render(<NodesPage />, { wrapper })

    expect(await screen.findByRole("button", { name: "Reconcile node node-01" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Reconcile node Node-02" })).toBeInTheDocument()
    // One merged row per node, with no spurious disconnected/unexpected split:
    // the Kubernetes-only "node-02" row must not appear alongside it.
    expect(screen.queryByText("node-02")).not.toBeInTheDocument()
    expect(screen.getAllByText("Node-02")).toHaveLength(1)
    expect(screen.queryByText("Disconnected")).not.toBeInTheDocument()
    expect(screen.queryByText("Unexpected")).not.toBeInTheDocument()
  })

  it("does not show Reconcile for a Kubernetes-only node with no control-plane record", async () => {
    mocks.k8sNodes = [k8sNode("node-01", "uid-1"), k8sNode("node-02", "uid-2"), k8sNode("rogue-01", "uid-3")]

    render(<NodesPage />, { wrapper })

    expect(await screen.findByRole("button", { name: "Reconcile node node-01" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Reconcile node node-02" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Reconcile node rogue-01" })).not.toBeInTheDocument()
    expect(await screen.findByText("Unexpected")).toBeInTheDocument()
  })
})
