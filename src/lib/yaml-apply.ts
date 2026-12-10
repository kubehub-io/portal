import * as yaml from "js-yaml"
import {
  applyK8sResource,
  getK8sResource,
  type APIDiscoveryResult,
  type ResourceDescriptor,
} from "@/lib/api/k8s-client"
import { resolveResourceFromDiscovery } from "@/hooks/use-api-discovery"
import type { Cluster } from "@/stores/cluster-store"

/**
 * Shared YAML handling for the Apply panel and the `/dashboard/yamlapply`
 * deeplink: parse documents, summarize what would be applied, and apply
 * them with server-side apply.
 */

export interface YamlResourceInfo {
  apiVersion: string
  kind: string
  name: string
  namespace: string
}

export interface ApplyResult {
  name: string
  kind: string
  namespace: string
  action: "created" | "updated" | "unchanged" | "error"
  error?: string
}

export function parseYamlDocuments(content: string): unknown[] {
  return yaml.loadAll(content)
}

export function parseYamlResource(doc: unknown): YamlResourceInfo {
  const obj = doc as Record<string, unknown>
  const meta = obj.metadata as Record<string, unknown> | undefined
  if (!obj.apiVersion || !obj.kind || !meta?.name) {
    throw new Error("Missing required fields: apiVersion, kind, metadata.name")
  }
  return {
    apiVersion: obj.apiVersion as string,
    kind: obj.kind as string,
    name: meta.name as string,
    namespace: (meta.namespace as string) ?? "",
  }
}

export function resolveResourceDescriptor(apiVersion: string, kind: string): ResourceDescriptor {
  const slashIdx = apiVersion.indexOf("/")
  if (slashIdx === -1) {
    return { version: apiVersion, resource: `${kind.toLowerCase()}s` }
  }
  return {
    group: apiVersion.slice(0, slashIdx),
    version: apiVersion.slice(slashIdx + 1),
    resource: `${kind.toLowerCase()}s`,
  }
}

export interface YamlDocumentSummary {
  info?: YamlResourceInfo
  error?: string
}

/** Summarize each non-empty document for review; per-document errors are reported, not thrown. */
export function summarizeYamlDocuments(docs: unknown[]): YamlDocumentSummary[] {
  const summaries: YamlDocumentSummary[] = []
  for (const doc of docs) {
    if (!doc) continue
    try {
      summaries.push({ info: parseYamlResource(doc) })
    } catch (e) {
      summaries.push({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  return summaries
}

const SERVER_OWNED_METADATA = new Set([
  "creationTimestamp",
  "deletionGracePeriodSeconds",
  "deletionTimestamp",
  "generation",
  "managedFields",
  "resourceVersion",
  "uid",
])

function comparableManifest(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparableManifest)
  if (!value || typeof value !== "object") return value

  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(source)) {
    if (key === "status") continue
    if (key === "metadata" && child && typeof child === "object") {
      const metadata: Record<string, unknown> = {}
      for (const [metadataKey, metadataValue] of Object.entries(child as Record<string, unknown>)) {
        if (!SERVER_OWNED_METADATA.has(metadataKey)) metadata[metadataKey] = comparableManifest(metadataValue)
      }
      result[key] = metadata
    } else {
      result[key] = comparableManifest(child)
    }
  }
  return result
}

/** True when every field supplied by the manifest already matches live state. */
function manifestMatchesLive(live: unknown, desired: unknown): boolean {
  if (Array.isArray(desired)) {
    return Array.isArray(live) && JSON.stringify(live) === JSON.stringify(desired)
  }
  if (desired && typeof desired === "object") {
    if (!live || typeof live !== "object" || Array.isArray(live)) return false
    return Object.entries(desired as Record<string, unknown>).every(([key, value]) =>
      manifestMatchesLive((live as Record<string, unknown>)[key], value),
    )
  }
  return live === desired
}

export interface ApplyYamlDocumentsOptions {
  cluster: Cluster
  docs: unknown[]
  discovery?: APIDiscoveryResult
  /** Called with each applied resource type so callers can invalidate caches. */
  invalidate?: (resource: string) => void
}

/**
 * Apply every document with server-side apply, reporting created/updated/
 * unchanged per document. A failing document is reported in its result
 * instead of aborting the rest, mirroring `kubectl apply` on a multi-doc file.
 */
export async function applyYamlDocuments(
  options: ApplyYamlDocumentsOptions,
): Promise<ApplyResult[]> {
  const { cluster, docs, discovery, invalidate } = options
  const results: ApplyResult[] = []

  for (const doc of docs) {
    if (!doc) continue
    try {
      const info = parseYamlResource(doc)
      const desc = resolveResourceFromDiscovery(info.apiVersion, info.kind, discovery)
        ?? resolveResourceDescriptor(info.apiVersion, info.kind)
      const ns = info.namespace || null
      const name = info.name

      // Probed only to report whether the resource was created or updated;
      // server-side apply decides that itself.
      let exists = false
      let unchanged = false
      try {
        const live = await getK8sResource(cluster, ns, desc, name)
        exists = true
        unchanged = manifestMatchesLive(
          comparableManifest(live),
          comparableManifest(doc),
        )
      } catch {
        exists = false
      }

      await applyK8sResource(cluster, ns, desc, name, doc)
      invalidate?.(desc.resource)
      results.push({
        name: info.name,
        kind: info.kind,
        namespace: info.namespace,
        action: exists ? (unchanged ? "unchanged" : "updated") : "created",
      })
    } catch (e) {
      results.push({
        name: "",
        kind: "",
        namespace: "",
        action: "error",
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }

  return results
}
