import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  applyK8sResource,
  getK8sResource,
} from "@/lib/api/k8s-client"
import type { Cluster } from "@/stores/cluster-store"
import {
  applyYamlDocuments,
  parseYamlDocuments,
  parseYamlResource,
  resolveResourceDescriptor,
  summarizeYamlDocuments,
} from "@/lib/yaml-apply"

vi.mock("@/lib/api/k8s-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/k8s-client")>()),
  getK8sResource: vi.fn(),
  applyK8sResource: vi.fn(),
}))

const getMock = vi.mocked(getK8sResource)
const applyMock = vi.mocked(applyK8sResource)

const cluster = {
  metadata: { name: "demo" },
  status: { publicDns: "demo.example.com" },
} as unknown as Cluster

const CONFIGMAP = `
apiVersion: v1
kind: ConfigMap
metadata:
  name: settings
  namespace: default
data:
  key: value
`

const DEPLOYMENT = `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: production
spec:
  replicas: 1
`

beforeEach(() => {
  getMock.mockReset()
  applyMock.mockReset()
  applyMock.mockResolvedValue({} as never)
})

describe("parse and summarize", () => {
  it("parses resource identity from documents", () => {
    const docs = parseYamlDocuments(CONFIGMAP)
    expect(parseYamlResource(docs[0])).toEqual({
      apiVersion: "v1",
      kind: "ConfigMap",
      name: "settings",
      namespace: "default",
    })
  })

  it("summarizes documents, skipping empties and reporting invalid ones", () => {
    const docs = parseYamlDocuments(`${CONFIGMAP}\n---\nkind: Secret\n`)
    const summaries = summarizeYamlDocuments(docs)

    expect(summaries).toHaveLength(2)
    expect(summaries[0].info?.kind).toBe("ConfigMap")
    expect(summaries[1].error).toMatch(/Missing required fields/)
  })

  it("throws on malformed YAML", () => {
    expect(() => parseYamlDocuments("a: [1,\n")).toThrow()
  })

  it("resolves descriptors by naive pluralization without discovery", () => {
    expect(resolveResourceDescriptor("v1", "ConfigMap")).toEqual({
      version: "v1",
      resource: "configmaps",
    })
    expect(resolveResourceDescriptor("apps/v1", "Deployment")).toEqual({
      group: "apps",
      version: "v1",
      resource: "deployments",
    })
  })
})

describe("applyYamlDocuments", () => {
  it("applies each document and reports created vs unchanged", async () => {
    const docs = parseYamlDocuments(`${CONFIGMAP}\n---\n${DEPLOYMENT}`)
    // ConfigMap already exists with identical content; Deployment does not.
    getMock.mockResolvedValueOnce(docs[0] as never)
    getMock.mockRejectedValueOnce(new Error("not found"))
    const invalidated: string[] = []

    const results = await applyYamlDocuments({
      cluster,
      docs,
      invalidate: (resource) => invalidated.push(resource),
    })

    expect(results).toEqual([
      expect.objectContaining({ kind: "ConfigMap", name: "settings", action: "unchanged" }),
      expect.objectContaining({ kind: "Deployment", name: "web", action: "created" }),
    ])
    expect(applyMock).toHaveBeenCalledTimes(2)
    expect(invalidated).toEqual(["configmaps", "deployments"])
    expect(getMock).toHaveBeenLastCalledWith(cluster, "production", {
      group: "apps",
      version: "v1",
      resource: "deployments",
    }, "web")
  })

  it("reports a per-document error without aborting the rest", async () => {
    const docs = parseYamlDocuments(`kind: Secret\n---\n${CONFIGMAP}`)
    getMock.mockRejectedValue(new Error("not found"))

    const results = await applyYamlDocuments({ cluster, docs })

    expect(results).toHaveLength(2)
    expect(results[0]).toMatchObject({ action: "error" })
    expect(results[0].error).toMatch(/Missing required fields/)
    expect(results[1]).toMatchObject({ action: "created", kind: "ConfigMap" })
    expect(applyMock).toHaveBeenCalledTimes(1)
  })
})
