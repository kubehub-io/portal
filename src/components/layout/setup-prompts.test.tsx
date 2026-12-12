import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { SetupPrompts } from "@/components/layout/setup-prompts"
import { useSetupPromptStore } from "@/stores/setup-prompt-store"

const mocks = vi.hoisted(() => ({
  clusters: [{ metadata: { name: "demo-cluster" } }] as { metadata: { name: string } }[],
  activeCluster: { metadata: { name: "demo-cluster" } } as { metadata: { name: string } } | null,
  nodes: [] as unknown[],
  listNodes: vi.fn(async () => mocks.nodes),
}))

vi.mock("@/hooks/use-clusters", () => ({
  useClusters: () => ({
    clusters: mocks.clusters,
    activeCluster: mocks.activeCluster,
    isLoading: false,
  }),
}))

vi.mock("@/lib/api/control-plane", () => ({
  listControlPlaneNodes: mocks.listNodes,
}))

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  useSetupPromptStore.setState({ dismissedKeys: [] })
  mocks.clusters = [{ metadata: { name: "demo-cluster" } }]
  mocks.activeCluster = { metadata: { name: "demo-cluster" } }
  mocks.nodes = []
  mocks.listNodes.mockClear()
})

describe("SetupPrompts", () => {
  it("hides the node prompt on Dismiss without navigating away", async () => {
    render(<SetupPrompts />, { wrapper })

    expect(await screen.findByText("Add your first node")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }))

    expect(screen.queryByText("Add your first node")).not.toBeInTheDocument()
    expect(useSetupPromptStore.getState().dismissedKeys).toEqual(["node:demo-cluster"])
  })

  it("keeps a dismissed prompt hidden when remounted, as on switching resource pages across layouts", async () => {
    const first = render(<SetupPrompts />, { wrapper })
    expect(await screen.findByText("Add your first node")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }))
    first.unmount()

    // A fresh mount (e.g. AppShell remounting on navigation to a page under
    // another layout) must not resurrect the dismissed prompt. A full page
    // refresh recreates the store, which is what makes it reappear.
    render(<SetupPrompts />, { wrapper })
    await waitFor(() => expect(mocks.listNodes).toHaveBeenCalledTimes(2))
    expect(screen.queryByText("Add your first node")).not.toBeInTheDocument()
  })

  it("dismisses the prompt when its CTA is clicked", async () => {
    render(<SetupPrompts />, { wrapper })

    const cta = await screen.findByRole("link", { name: /add node/i })
    fireEvent.click(cta)

    expect(useSetupPromptStore.getState().dismissedKeys).toEqual(["node:demo-cluster"])
    expect(screen.queryByText("Add your first node")).not.toBeInTheDocument()
  })

  it("does not let dismissing the cluster prompt hide the node prompt for a later cluster", async () => {
    mocks.clusters = []
    mocks.activeCluster = null
    const first = render(<SetupPrompts />, { wrapper })

    expect(await screen.findByText("Start by creating a cluster")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }))
    first.unmount()

    mocks.clusters = [{ metadata: { name: "demo-cluster" } }]
    mocks.activeCluster = { metadata: { name: "demo-cluster" } }
    render(<SetupPrompts />, { wrapper })

    expect(await screen.findByText("Add your first node")).toBeInTheDocument()
  })
})
