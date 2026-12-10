import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import YamlApplyPage from "./page"

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  apply: vi.fn<
    (options: unknown) => Promise<
      { kind: string; name: string; namespace: string; action: "created" }[]
    >
  >(async () => [
    { kind: "ConfigMap", name: "settings", namespace: "default", action: "created" as const },
  ]),
  search: "",
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(mocks.search),
}))

vi.mock("@/stores/cluster-store", () => ({
  useClusterStore: (selector: (s: unknown) => unknown) =>
    selector({
      activeCluster: {
        metadata: { name: "demo-cluster" },
        status: { publicDns: "demo.example.com" },
        spec: {},
      },
    }),
}))

vi.mock("@/hooks/use-api-discovery", () => ({
  useAPIDiscovery: () => ({ data: undefined, isLoading: false }),
}))

vi.mock("@/lib/yaml-apply", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/yaml-apply")>()),
  applyYamlDocuments: mocks.apply,
}))

const CONFIGMAP = `apiVersion: v1
kind: ConfigMap
metadata:
  name: settings
  namespace: default
data:
  key: value
`

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  mocks.replace.mockReset()
  mocks.apply.mockReset()
  mocks.apply.mockResolvedValue([
    { kind: "ConfigMap", name: "settings", namespace: "default", action: "created" },
  ])
  mocks.search = new URLSearchParams({
    content: Buffer.from(CONFIGMAP, "utf8").toString("base64"),
  }).toString()
})

describe("YamlApplyPage", () => {
  it("shows the decoded YAML for review and applies only after approval", async () => {
    render(<YamlApplyPage />, { wrapper })

    expect(await screen.findByText("ConfigMap/settings")).toBeInTheDocument()
    expect(document.querySelector("pre")?.textContent).toBe(CONFIGMAP)
    expect(mocks.apply).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: /approve & apply/i }))

    await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1))
    const callArg = mocks.apply.mock.calls[0][0] as unknown as {
      cluster: { metadata: { name: string } }
      docs: unknown[]
    }
    expect(callArg.cluster.metadata.name).toBe("demo-cluster")
    expect(callArg.docs).toHaveLength(1)

    expect(await screen.findByText(/Apply finished/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(mocks.replace).toHaveBeenCalledWith("/dashboard")
  })

  it("cancel leaves without applying", async () => {
    render(<YamlApplyPage />, { wrapper })
    await screen.findByText("ConfigMap/settings")

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

    expect(mocks.replace).toHaveBeenCalledWith("/dashboard")
    expect(mocks.apply).not.toHaveBeenCalled()
  })

  it("does not offer approval for an undecodable payload", async () => {
    mocks.search = new URLSearchParams({ content: "!!!not-base64!!!" }).toString()

    render(<YamlApplyPage />, { wrapper })

    expect(await screen.findByText(/does not contain valid base64-encoded YAML/)).toBeInTheDocument()
    expect(screen.queryByText("ConfigMap/settings")).not.toBeInTheDocument()
    expect(mocks.apply).not.toHaveBeenCalled()
  })
})
