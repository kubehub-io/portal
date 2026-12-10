import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import type { ClusterShellWorkbenchStatus } from "@/components/resources/cluster-shell"
import { ShellCommandDialog } from "@/components/deeplink/shell-command-dialog"

function shellStatus(
  overrides: Partial<ClusterShellWorkbenchStatus> = {},
): ClusterShellWorkbenchStatus {
  return {
    phase: "ready",
    isolation: "gvisor",
    namespace: "agent-sandbox",
    podName: "portal-shell-user",
    connected: true,
    error: null,
    ...overrides,
  }
}

function renderDialog(
  props: Partial<React.ComponentProps<typeof ShellCommandDialog>> = {},
) {
  const onApprove = vi.fn(() => true)
  const onCancel = vi.fn()
  render(
    <ShellCommandDialog
      command="kubectl get pods -n default"
      shellStatus={shellStatus()}
      clusterName="demo-cluster"
      open
      onApprove={onApprove}
      onCancel={onCancel}
      {...props}
    />,
  )
  return { onApprove, onCancel }
}

describe("ShellCommandDialog", () => {
  it("shows the decoded command for review and approves when the shell is connected", () => {
    const { onApprove } = renderDialog()

    expect(screen.getByText("Run a shell command?")).toBeInTheDocument()
    expect(screen.getByText("kubectl get pods -n default")).toBeInTheDocument()
    expect(screen.getByText(/demo-cluster/)).toBeInTheDocument()
    expect(screen.getByText(/Shell connected and ready/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /approve & run/i }))
    expect(onApprove).toHaveBeenCalledTimes(1)
  })

  it("does not run anything when cancelled", () => {
    const { onApprove, onCancel } = renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onApprove).not.toHaveBeenCalled()
  })

  it("disables approval until the background shell connects", () => {
    renderDialog({
      shellStatus: shellStatus({ phase: "creating", connected: false }),
    })

    expect(screen.getByText(/Starting shell in the background/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /approve & run/i })).toBeDisabled()
  })

  it("surfaces shell startup failure instead of offering approval", () => {
    renderDialog({
      shellStatus: shellStatus({ phase: "error", connected: false, error: "sandbox boom" }),
    })

    expect(screen.getByText(/sandbox boom/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /approve & run/i })).toBeDisabled()
  })

  it("makes control characters in the command visible for review", () => {
    renderDialog({ command: "echo \u001b[31mred" })

    expect(screen.getByText("echo \\x1B[31mred")).toBeInTheDocument()
  })

  it("offers no approval for an undecodable command", () => {
    const { onApprove } = renderDialog({ command: null })

    expect(screen.getByText(/invalid or empty/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /approve & run/i })).not.toBeInTheDocument()
    expect(onApprove).not.toHaveBeenCalled()
  })

  it("reports when the shell drops before the command can be sent", () => {
    const onApprove = vi.fn(() => false)
    render(
      <ShellCommandDialog
        command="kubectl get pods"
        shellStatus={shellStatus()}
        clusterName="demo-cluster"
        open
        onApprove={onApprove}
        onCancel={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: /approve & run/i }))

    expect(onApprove).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/not connected yet/)).toBeInTheDocument()
  })
})
