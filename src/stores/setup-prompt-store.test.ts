import { beforeEach, describe, expect, it } from "vitest"
import { useSetupPromptStore } from "@/stores/setup-prompt-store"

function store() {
  return useSetupPromptStore.getState()
}

describe("setup prompt store", () => {
  beforeEach(() => {
    useSetupPromptStore.setState({ dismissedKeys: [] })
  })

  it("remembers a dismissed prompt instance", () => {
    store().dismiss("node:demo-cluster")

    expect(store().dismissedKeys).toEqual(["node:demo-cluster"])
  })

  it("does not record the same prompt twice", () => {
    store().dismiss("node:demo-cluster")
    store().dismiss("node:demo-cluster")

    expect(store().dismissedKeys).toEqual(["node:demo-cluster"])
  })

  it("scopes dismissal per prompt instance", () => {
    store().dismiss("cluster")
    store().dismiss("node:demo-cluster")

    expect(store().dismissedKeys).toEqual(["cluster", "node:demo-cluster"])
  })
})
