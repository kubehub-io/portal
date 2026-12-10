import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import ShellCommandPage from "./page"

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  sendInput: vi.fn(() => true),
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

vi.mock("@/components/resources/cluster-shell", async () => {
  const React = await import("react")
  interface MockProps {
    onStatusChange?: (status: unknown) => void
  }
  const ClusterShell = React.forwardRef<unknown, MockProps>(function MockClusterShell(
    props,
    ref,
  ) {
    React.useImperativeHandle(ref, () => ({ sendInput: mocks.sendInput }))
    const reportedRef = React.useRef(false)
    React.useEffect(() => {
      if (reportedRef.current) return
      reportedRef.current = true
      props.onStatusChange?.({
        phase: "ready",
        isolation: "gvisor",
        namespace: "agent-sandbox",
        podName: "portal-shell-x",
        connected: true,
        error: null,
      })
    }, [props])
    return React.createElement("div", null, "mock cluster shell")
  })
  return { ClusterShell }
})

const COMMAND = "kubectl get pods -n default"

beforeEach(() => {
  mocks.replace.mockReset()
  mocks.sendInput.mockReset()
  mocks.sendInput.mockReturnValue(true)
  mocks.search = new URLSearchParams({
    command: Buffer.from(COMMAND, "utf8").toString("base64"),
  }).toString()
})

describe("ShellCommandPage", () => {
  it("launches the shell in the background but sends nothing before approval", async () => {
    render(<ShellCommandPage />)

    expect(await screen.findByText("mock cluster shell")).toBeInTheDocument()
    expect(screen.getByText(COMMAND)).toBeInTheDocument()
    expect(mocks.sendInput).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: /approve & run/i }))

    await waitFor(() =>
      expect(mocks.sendInput).toHaveBeenCalledWith(`${COMMAND}\r`),
    )
    expect(mocks.replace).toHaveBeenCalledWith("/dashboard/shellcommand")
    expect(await screen.findByText("Command sent")).toBeInTheDocument()
  })

  it("cancel leaves without sending the command", async () => {
    render(<ShellCommandPage />)
    await screen.findByText(COMMAND)

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

    expect(mocks.replace).toHaveBeenCalledWith("/dashboard")
    expect(mocks.sendInput).not.toHaveBeenCalled()
  })

  it("does not launch a shell for an undecodable command", async () => {
    mocks.search = new URLSearchParams({ command: "!!!not-base64!!!" }).toString()

    render(<ShellCommandPage />)

    expect(await screen.findByText(/does not contain a valid base64-encoded command/)).toBeInTheDocument()
    expect(screen.queryByText("mock cluster shell")).not.toBeInTheDocument()
  })
})
