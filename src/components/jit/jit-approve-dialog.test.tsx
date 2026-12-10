import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { approveJITRequest } from "@/lib/api/control-plane"
import { JitApproveDialog } from "@/components/jit/jit-approve-dialog"

vi.mock("@/lib/api/control-plane", () => ({
  approveJITRequest: vi.fn(),
  signJITRequest: vi.fn(),
  statusJITRequest: vi.fn(),
  renewJITRequest: vi.fn(),
}))

const approveMock = vi.mocked(approveJITRequest)

function makeToken(payload: Record<string, unknown>): string {
  const b64url = (value: unknown) =>
    Buffer.from(JSON.stringify(value), "utf8").toString("base64url")
  return `${b64url({ alg: "none", typ: "JWT" })}.${b64url(payload)}.signature`
}

function roleToken(): string {
  return makeToken({
    iss: "kubehubjit",
    jit: true,
    azp: "my-agent",
    service_account: "default/e2e-sa",
    role: "pod-reader",
    cluster_name: "demo-cluster",
    namespace: "production",
    request_id: "req-1",
    exp: Math.floor(Date.now() / 1000) + 600,
  })
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

function renderDialog(token: string, onClose = vi.fn()) {
  render(<JitApproveDialog token={token} open onClose={onClose} />, { wrapper })
  return onClose
}

beforeEach(() => {
  approveMock.mockReset()
})

describe("JitApproveDialog", () => {
  it("shows the requested permission from the token claims", () => {
    renderDialog(roleToken())

    expect(screen.getByText("Permission request from my-agent")).toBeInTheDocument()
    expect(screen.getByText("default/e2e-sa")).toBeInTheDocument()
    expect(screen.getByText("Role")).toBeInTheDocument()
    expect(screen.getByText("pod-reader")).toBeInTheDocument()
    expect(screen.getByText("demo-cluster")).toBeInTheDocument()
    expect(screen.getByText("production")).toBeInTheDocument()
  })

  it("shows a ClusterRole request as a ClusterRole", () => {
    renderDialog(
      makeToken({
        azp: "ci-bot",
        service_account: "kube-system/deployer",
        cluster_role: "cluster-admin",
        cluster_name: "staging",
        exp: Math.floor(Date.now() / 1000) + 600,
      }),
    )

    expect(screen.getByText("Permission request from ci-bot")).toBeInTheDocument()
    expect(screen.getByText("ClusterRole")).toBeInTheDocument()
    expect(screen.getByText("cluster-admin")).toBeInTheDocument()
    expect(screen.getByText("staging")).toBeInTheDocument()
  })

  it("approves with the chosen validFor and maxRenew, then reports the binding", async () => {
    const token = roleToken()
    approveMock.mockResolvedValue({
      status: "approved",
      role_binding_name: "jit-req-1-production",
      details: { valid_for: "5m", max_renew: "2" },
    })
    const onClose = renderDialog(token)

    fireEvent.change(screen.getByLabelText(/max renew/i), { target: { value: "2" } })
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))

    await waitFor(() =>
      expect(approveMock).toHaveBeenCalledWith("demo-cluster", {
        jitRequestToken: token,
        validFor: "5m",
        maxRenew: 2,
      }),
    )
    expect(await screen.findByText("Permission approved")).toBeInTheDocument()
    expect(screen.getByText("jit-req-1-production")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("cancel closes without calling the approve API", () => {
    const onClose = renderDialog(roleToken())

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(approveMock).not.toHaveBeenCalled()
  })

  it("rejects a maxRenew above 10 without calling the API", async () => {
    renderDialog(roleToken())

    fireEvent.change(screen.getByLabelText(/max renew/i), { target: { value: "11" } })
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))

    expect(await screen.findByText(/between 0 and 10/)).toBeInTheDocument()
    expect(approveMock).not.toHaveBeenCalled()
  })

  it("disables approval for an expired token", () => {
    renderDialog(
      makeToken({
        azp: "my-agent",
        service_account: "default/e2e-sa",
        role: "pod-reader",
        cluster_name: "demo-cluster",
        namespace: "production",
        exp: Math.floor(Date.now() / 1000) - 60,
      }),
    )

    expect(screen.getByText(/has expired/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled()
  })

  it("reports a malformed token instead of offering approval", () => {
    renderDialog("not-a-jwt")

    expect(screen.getByText(/is invalid/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument()
  })
})
