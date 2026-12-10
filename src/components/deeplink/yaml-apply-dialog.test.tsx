import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { YamlApplyDialog } from "@/components/deeplink/yaml-apply-dialog"
import type { ApplyResult } from "@/lib/yaml-apply"

const CONFIGMAP = `apiVersion: v1
kind: ConfigMap
metadata:
  name: settings
  namespace: default
data:
  key: value
`

function renderDialog(
  props: Partial<React.ComponentProps<typeof YamlApplyDialog>> = {},
) {
  const onApply = vi.fn<() => Promise<ApplyResult[]>>(async () => [
    { kind: "ConfigMap", name: "settings", namespace: "default", action: "created" },
  ])
  const onClose = vi.fn()
  render(
    <YamlApplyDialog
      content={CONFIGMAP}
      clusterName="demo-cluster"
      open
      onApply={onApply}
      onClose={onClose}
      {...props}
    />,
  )
  return { onApply, onClose }
}

describe("YamlApplyDialog", () => {
  it("summarizes the manifests and shows the full YAML for review", () => {
    renderDialog()

    expect(screen.getByText("Apply YAML from a link?")).toBeInTheDocument()
    expect(screen.getByText("ConfigMap/settings")).toBeInTheDocument()
    expect(screen.getByText("v1")).toBeInTheDocument()
    expect(screen.getByText("default")).toBeInTheDocument()
    expect(document.querySelector("pre")?.textContent).toBe(CONFIGMAP)
  })

  it("applies only after approval and then reports results", async () => {
    const { onApply, onClose } = renderDialog()

    fireEvent.click(screen.getByRole("button", { name: /approve & apply/i }))

    expect(await screen.findByText(/Apply finished/)).toBeInTheDocument()
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/Created/)).toBeInTheDocument()
    expect(screen.getByText("ConfigMap/settings")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("applies nothing when cancelled", () => {
    const { onApply, onClose } = renderDialog()

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onApply).not.toHaveBeenCalled()
  })

  it("blocks approval for a manifest missing required fields", () => {
    renderDialog({ content: "apiVersion: v1\nkind: ConfigMap\nmetadata: {}\n" })

    expect(screen.getByText(/Document 1: Missing required fields/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /approve & apply/i })).toBeDisabled()
  })

  it("blocks approval for malformed YAML", () => {
    renderDialog({ content: "a: [1,\n" })

    expect(screen.getByText(/could not be parsed/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /approve & apply/i })).toBeDisabled()
  })

  it("waits for background API discovery before offering approval", () => {
    renderDialog({ discoveryLoading: true })

    expect(screen.getByText(/Resolving resource types/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /approve & apply/i })).toBeDisabled()
  })

  it("surfaces an apply failure and allows retry", async () => {
    const onApply = vi.fn<() => Promise<ApplyResult[]>>()
      .mockRejectedValueOnce(new Error("apiserver rejected it"))
      .mockResolvedValueOnce([
        { kind: "ConfigMap", name: "settings", namespace: "default", action: "updated" },
      ])
    render(
      <YamlApplyDialog content={CONFIGMAP} clusterName="demo" open onApply={onApply} onClose={vi.fn()} />,
    )

    fireEvent.click(screen.getByRole("button", { name: /approve & apply/i }))
    expect(await screen.findByText(/apiserver rejected it/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: /approve & apply/i }))
    await waitFor(() => expect(screen.getByText(/Apply finished/)).toBeInTheDocument())
    expect(onApply).toHaveBeenCalledTimes(2)
  })
})
