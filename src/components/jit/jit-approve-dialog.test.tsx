import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  approveElevatedPermission,
  statusElevatedPermission,
  type ElevatedPermissionStatusResponse,
} from "@/lib/api/control-plane"
import { isStandaloneWindow } from "@/lib/window-mode"
import { JitApproveDialog } from "@/components/jit/jit-approve-dialog"

vi.mock("@/lib/api/control-plane", () => ({
  approveElevatedPermission: vi.fn(),
  statusElevatedPermission: vi.fn(),
}))

vi.mock("@/lib/window-mode", () => ({
  isStandaloneWindow: vi.fn(() => false),
}))

const statusMock = vi.mocked(statusElevatedPermission)
const approveMock = vi.mocked(approveElevatedPermission)
const standaloneMock = vi.mocked(isStandaloneWindow)

function statusResponse(
  overrides: Partial<ElevatedPermissionStatusResponse> = {},
): ElevatedPermissionStatusResponse {
  return {
    id: "req-1",
    cluster_id: "cluster-1",
    cluster_name: "demo-cluster",
    state: "pending",
    approved: false,
    request: {
      source: "my-agent",
      service_account: "production/e2e-sa",
      service_account_name: "e2e-sa",
      service_account_namespace: "production",
    },
    permission: {
      role: "pod-reader",
      namespace: "production",
      binding_kind: "RoleBinding",
      role_binding_name: "jit-req-1-production",
    },
    requested_at: "2026-12-18T10:00:00Z",
    expires_at: "2026-12-18T10:10:00Z",
    ...overrides,
  }
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

function renderDialog(onClose = vi.fn()) {
  render(<JitApproveDialog clusterName="demo-cluster" requestId="req-1" open onClose={onClose} />, {
    wrapper,
  })
  return onClose
}

beforeEach(() => {
  statusMock.mockReset()
  approveMock.mockReset()
  standaloneMock.mockReturnValue(false)
  statusMock.mockResolvedValue(statusResponse())
})

describe("JitApproveDialog", () => {
  it("shows the requested permission from the status response", async () => {
    renderDialog()

    expect(await screen.findByText("Permission request from my-agent")).toBeInTheDocument()
    expect(screen.getByText("production/e2e-sa")).toBeInTheDocument()
    expect(screen.getByText("Role")).toBeInTheDocument()
    expect(screen.getByText("pod-reader")).toBeInTheDocument()
    expect(screen.getByText("demo-cluster")).toBeInTheDocument()
    expect(screen.getByText("production")).toBeInTheDocument()
    expect(statusMock).toHaveBeenCalledWith("demo-cluster", "req-1")
  })

  it("shows a ClusterRole request as a ClusterRole", async () => {
    statusMock.mockResolvedValue(
      statusResponse({
        permission: { cluster_role: "cluster-admin", binding_kind: "ClusterRoleBinding" },
      }),
    )
    renderDialog()

    expect(await screen.findByText("ClusterRole")).toBeInTheDocument()
    expect(screen.getByText("cluster-admin")).toBeInTheDocument()
  })

  it("shows a cluster-wide grant as {cluster-wide}, not the service account namespace", async () => {
    statusMock.mockResolvedValue(
      statusResponse({
        permission: {
          role: "",
          cluster_role: "view",
          namespace: "",
          binding_kind: "ClusterRoleBinding",
          cluster_role_binding_name: "jit-req-1",
        },
        request: {
          source: "chatgpt",
          service_account: "agent-sandbox/agent-sa",
          service_account_name: "agent-sa",
          service_account_namespace: "agent-sandbox",
        },
      }),
    )
    renderDialog()

    expect(await screen.findByText("{cluster-wide}")).toBeInTheDocument()
    expect(screen.getByText("agent-sandbox/agent-sa")).toBeInTheDocument()
    // The service account namespace must not leak into the Namespace row.
    expect(screen.queryByText("agent-sandbox", { selector: "dd" })).not.toBeInTheDocument()
  })

  it("shows the ClusterRole when the API sends role as an empty string", async () => {
    // The API serializes the unused grant field as "" rather than omitting it.
    statusMock.mockResolvedValue(
      statusResponse({
        permission: {
          role: "",
          cluster_role: "admin",
          namespace: "kube-monitoring",
          binding_kind: "RoleBinding",
          role_binding_name: "jit-req-1-kube-monitoring",
        },
      }),
    )
    renderDialog()

    expect(await screen.findByText("ClusterRole")).toBeInTheDocument()
    // With the empty-string role taking the ?? branch, this value rendered blank.
    expect(screen.getByText("admin")).toBeInTheDocument()
  })

  it("approves with the chosen validFor and maxRenew, then reports the binding", async () => {
    approveMock.mockResolvedValue({
      id: "req-1",
      status: "approved",
      role_binding_name: "jit-req-1-production",
      details: { valid_for: "5m", max_renew: "2" },
    })
    const onClose = renderDialog()

    fireEvent.change(await screen.findByLabelText(/max renew/i), { target: { value: "2" } })
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))

    await waitFor(() =>
      expect(approveMock).toHaveBeenCalledWith("demo-cluster", "req-1", {
        validFor: "5m",
        maxRenew: 2,
      }),
    )
    expect(await screen.findByText("Permission approved")).toBeInTheDocument()
    expect(screen.getByText("jit-req-1-production")).toBeInTheDocument()
    // A normal tab is not auto-closed, so no countdown is shown.
    expect(screen.queryByText(/window will be closed/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("rejects a maxRenew above 10 without calling the API", async () => {
    renderDialog()

    fireEvent.change(await screen.findByLabelText(/max renew/i), { target: { value: "11" } })
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))

    expect(await screen.findByText(/between 0 and 10/)).toBeInTheDocument()
    expect(approveMock).not.toHaveBeenCalled()
  })

  it("disables approval for an expired request", async () => {
    statusMock.mockResolvedValue(statusResponse({ state: "expired" }))
    renderDialog()

    expect(await screen.findByText(/has expired/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled()
  })

  it("shows an already-approved request without an approval form", async () => {
    statusMock.mockResolvedValue(
      statusResponse({
        state: "approved",
        approved: true,
        not_after: Math.floor(Date.now() / 1000) + 600,
        valid_for: 300,
        max_renew: 3,
        bindings: [{ kind: "RoleBinding", name: "jit-req-1-production", namespace: "production" }],
      }),
    )
    renderDialog()

    expect(await screen.findByText("Permission approved")).toBeInTheDocument()
    expect(screen.getByText("jit-req-1-production (production)")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument()
  })

  it("reports a status error instead of offering approval", async () => {
    statusMock.mockRejectedValue(new Error("elevated permission request not found"))
    renderDialog()

    // The status query retries once before reporting the error.
    expect(
      await screen.findByText("elevated permission request not found", {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument()
  })

  it("cancel closes without calling the approve API", async () => {
    const onClose = renderDialog()

    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }))

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(approveMock).not.toHaveBeenCalled()
  })

  it("counts down and closes the popup window after approval", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      standaloneMock.mockReturnValue(true)
      approveMock.mockResolvedValue({
        id: "req-1",
        status: "approved",
        role_binding_name: "jit-req-1-production",
        details: { valid_for: "5m", max_renew: "0" },
      })
      const closeSpy = vi.spyOn(window, "close").mockImplementation(() => {})
      renderDialog()

      fireEvent.click(await screen.findByRole("button", { name: "Approve" }))

      expect(await screen.findByText("Permission approved")).toBeInTheDocument()
      expect(screen.getByText("jitRequest approved, window will be closed in 3")).toBeInTheDocument()

      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(screen.getByText("jitRequest approved, window will be closed in 2")).toBeInTheDocument()

      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(screen.getByText("jitRequest approved, window will be closed in 1")).toBeInTheDocument()

      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(closeSpy).toHaveBeenCalled()
      expect(screen.getByText("jitRequest approved, you can close this window now")).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
