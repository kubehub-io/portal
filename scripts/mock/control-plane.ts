import type { IncomingMessage } from "node:http"
import {
  MOCK_CLUSTERS,
  MOCK_METADATA_REGIONS,
  MOCK_NODES,
  type MockCluster,
  type MockK8sObject,
} from "./data.ts"
import { readBody, sendJson, sendText, type Handler } from "./util.ts"

const API_BASE = "/apis/v202611"
const API_VERSION = "v202611"

interface MockPersonalAccessToken {
  id: string
  name: string
  permissions: string[]
  createdAt: string
  expiresAt: string | null
  revokedAt: string | null
}

interface MockState {
  clusters: MockCluster[]
  nodes: MockK8sObject[]
  personalAccessTokens: MockPersonalAccessToken[]
}

const MOCK_PAT_PERMISSIONS = [
  "cluster:create",
  "cluster:read",
  "cluster:update",
  "cluster:delete",
  "cluster:downloadKubeconfig",
  "node:create",
  "node:read",
  "node:update",
  "node:delete",
  "node:bootstrap",
  "nodeJoinToken:create",
  "nodeReconcileToken:create",
]

function createState(): MockState {
  return {
    clusters: JSON.parse(JSON.stringify(MOCK_CLUSTERS)),
    nodes: JSON.parse(JSON.stringify(MOCK_NODES)),
    personalAccessTokens: [
      {
        id: "mock-pat-example",
        name: "example-ci",
        permissions: ["cluster:create", "cluster:read"],
        createdAt: new Date(Date.now() - 86_400_000).toISOString(),
        expiresAt: null,
        revokedAt: null,
      },
    ],
  }
}

function b64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url")
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1]
    return part ? (JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

type UpdateResult = MockCluster | { conflict: string } | null

function updateCollectionItem(state: MockState, name: string, body: MockCluster, req: IncomingMessage): UpdateResult {
  const index = state.clusters.findIndex((c) => c.metadata?.name === name)
  if (index === -1) return null

  const current = state.clusters[index]
  const etag = req.headers["if-match"]
  if (!etag || current.metadata?.etag !== etag) {
    return { conflict: "Optimistic concurrency conflict: current etag differs from If-Match" }
  }

  const item: MockCluster = {
    ...body,
    metadata: { ...(body.metadata ?? {}), name, etag },
  }
  const lastOperation = item.status?.lastOperation
  if (lastOperation) {
    item.status = {
      ...item.status,
      lastOperation: {
        ...lastOperation,
        startedOn: new Date().toISOString(),
        finishedAt: undefined,
      },
    }
  }
  state.clusters[index] = item
  return item
}

const KUBECONFIG_TEMPLATE = (dns: string, user: string): string => `apiVersion: v1
kind: Config
clusters:
- cluster:
    server: https://${dns}:8443
  name: mock-cluster
contexts:
- context:
    cluster: mock-cluster
    user: ${user}
  name: mock-context
current-context: mock-context
users:
- name: ${user}
  user:
    token: mock-kubeconfig-token`

export function controlPlaneHandler(): Handler {
  const state = createState()

  return async (req, res) => {
    const method = (req.method ?? "GET").toUpperCase()
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`)
    const path = url.pathname

    if (path === `${API_BASE}/clusters` && method === "GET") {
      return sendJson(res, 200, { apiVersion: API_VERSION, kind: "ClusterList", items: state.clusters })
    }

    if (path === `${API_BASE}/clusters` && method === "POST") {
      const cluster = JSON.parse((await readBody(req)).toString("utf8")) as MockCluster
      cluster.metadata = { ...(cluster.metadata ?? {}), etag: "etag-0" }
      cluster.status = {
        ...(cluster.status ?? {}),
        publicDns: cluster.status?.publicDns ?? "localhost",
        localDnsDomain: cluster.status?.localDnsDomain ?? `${cluster.metadata?.name}.local.kubehub.dev`,
        state: "Running",
        lastOperation: {
          operationName: "Provisioning",
          startedOn: new Date().toISOString(),
        },
        controlPlaneComponents: {},
      }
      state.clusters.push(cluster)
      return sendJson(res, 200, cluster)
    }

    const clusterMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)$`))
    if (clusterMatch) {
      const name = decodeURIComponent(clusterMatch[1])

      if (method === "DELETE") {
        state.clusters = state.clusters.filter((c) => c.metadata?.name !== name)
        res.writeHead(204)
        return res.end()
      }

      if (method === "PUT") {
        const body = JSON.parse((await readBody(req)).toString("utf8")) as MockCluster
        const updated = updateCollectionItem(state, name, body, req)
        if (!updated) return sendJson(res, 404, { message: `Cluster ${name} not found` })
        if ("conflict" in updated) return sendJson(res, 409, { message: updated.conflict })
        return sendJson(res, 200, updated)
      }

      if (method === "GET") {
        const cluster = state.clusters.find((c) => c.metadata?.name === name)
        if (!cluster) return sendJson(res, 404, { message: `Cluster ${name} not found` })
        return sendJson(res, 200, cluster)
      }
    }

    const kubeconfigMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/downloadkubeconfig$`))
    if (kubeconfigMatch && (method === "GET" || method === "POST")) {
      const name = decodeURIComponent(kubeconfigMatch[1])
      const cluster = state.clusters.find((c) => c.metadata?.name === name)
      if (!cluster) return sendJson(res, 404, { message: `Cluster ${name} not found` })
      return sendText(res, 200, KUBECONFIG_TEMPLATE(cluster.status?.publicDns ?? "mock.local", "mock-user"), "text/yaml; charset=utf-8")
    }

    const nodeJoinTokenMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/nodeJoinToken$`))
    if (nodeJoinTokenMatch && method === "POST") {
      const name = decodeURIComponent(nodeJoinTokenMatch[1])
      const cluster = state.clusters.find((c) => c.metadata?.name === name)
      if (!cluster) return sendJson(res, 404, { message: `Cluster ${name} not found` })
      return sendJson(res, 200, {
        nodeJoinToken: `mock-node-join-token-${Date.now()}`,
        token_type: "Bearer",
        expires_in: 600,
        scope: `cluster:${name}:node:join`,
      })
    }

    if (path === `${API_BASE}/personalAccessTokens` && method === "GET") {
      return sendJson(res, 200, state.personalAccessTokens)
    }

    if (path === `${API_BASE}/personalAccessTokens` && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8")) as {
        name?: string
        permissions?: string[]
        expiresAt?: string
      }
      if (!body.name) return sendJson(res, 400, { message: "name is required" })
      const info: MockPersonalAccessToken = {
        id: `mock-pat-${Date.now()}`,
        name: body.name,
        permissions: body.permissions?.length ? body.permissions : [...MOCK_PAT_PERMISSIONS],
        createdAt: new Date().toISOString(),
        expiresAt: body.expiresAt ?? null,
        revokedAt: null,
      }
      state.personalAccessTokens.push(info)
      return sendJson(res, 201, {
        ...info,
        token: `mock-personal-access-token-${Date.now()}`,
        token_type: "Bearer",
      })
    }

    const patMatch = path.match(new RegExp(`^${API_BASE}/personalAccessTokens/([^/]+)$`))
    if (patMatch && method === "DELETE") {
      const token = state.personalAccessTokens.find((t) => t.id === decodeURIComponent(patMatch[1]))
      if (!token) return sendJson(res, 404, { message: "Token not found" })
      token.revokedAt = new Date().toISOString()
      res.writeHead(204)
      return res.end()
    }

    const jitApproveMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/jitRequests/approve$`))
    if (jitApproveMatch && method === "POST") {
      const name = decodeURIComponent(jitApproveMatch[1])
      const cluster = state.clusters.find((c) => c.metadata?.name === name)
      if (!cluster) return sendJson(res, 404, { message: `Cluster ${name} not found` })
      const body = JSON.parse((await readBody(req)).toString("utf8")) as {
        jitRequestToken?: string
        validFor?: string
        maxRenew?: number
      }
      if (!body.jitRequestToken) return sendJson(res, 400, { message: "jitRequestToken is required" })
      const claims = decodeJwtPayload(body.jitRequestToken)
      const requestId = String(claims.request_id ?? claims.requestId ?? "mock-request")
      const namespace = typeof claims.namespace === "string" ? claims.namespace : undefined
      const clusterRole = String(claims.cluster_role ?? claims.clusterRole ?? "")
      return sendJson(res, 200, {
        status: "approved",
        details: {
          source: String(claims.azp ?? claims.source ?? ""),
          tenant_id: String(claims.tenant_id ?? ""),
          cluster_id: String(claims.cluster_id ?? name),
          service_account: String(claims.service_account ?? claims.serviceAccount ?? ""),
          role: String(claims.role ?? ""),
          namespace: namespace ?? "",
          cluster_role: clusterRole,
          valid_for: body.validFor ?? "5m",
          max_renew: String(body.maxRenew ?? 3),
        },
        ...(namespace ? { role_binding_name: `jit-${requestId}-${namespace}` } : {}),
        ...(!namespace && clusterRole ? { cluster_role_binding_name: `jit-${requestId}` } : {}),
      })
    }

    const jitSignMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/jitRequests$`))
    if (jitSignMatch && method === "POST") {
      const name = decodeURIComponent(jitSignMatch[1])
      const cluster = state.clusters.find((c) => c.metadata?.name === name)
      if (!cluster) return sendJson(res, 404, { message: `Cluster ${name} not found` })
      const body = JSON.parse((await readBody(req)).toString("utf8")) as Record<string, unknown>
      const requestId = String(body.requestId ?? `mock-${Date.now()}`)
      const now = Math.floor(Date.now() / 1000)
      const payload = {
        iss: "kubehubjit",
        jit: true,
        azp: body.source ?? "",
        tenant_id: body.tenantId ?? "",
        cluster_id: name,
        cluster_name: name,
        service_account: body.serviceAccount ?? "",
        role: body.role ?? "",
        cluster_role: body.clusterRole ?? "",
        namespace: body.namespace ?? "",
        request_id: requestId,
        iat: now,
        exp: now + 600,
      }
      const token = `${b64urlJson({ alg: "none", typ: "JWT" })}.${b64urlJson(payload)}.mock-signature`
      return sendJson(res, 200, {
        jit_request_token: token,
        request_id: requestId,
        expires_at: new Date((now + 600) * 1000).toISOString(),
      })
    }

    const jitStatusMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/jitRequests/([^/]+)/status$`))
    if (jitStatusMatch && method === "GET") {
      return sendJson(res, 200, {
        approved: false,
        request_id: decodeURIComponent(jitStatusMatch[2]),
        cluster_id: decodeURIComponent(jitStatusMatch[1]),
      })
    }

    const jitRenewMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/jitRequests/([^/]+)/renew$`))
    if (jitRenewMatch && method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8")) as { jitRequestToken?: string }
      if (!body.jitRequestToken) return sendJson(res, 400, { message: "jitRequestToken is required" })
      return sendJson(res, 200, {
        status: "renewed",
        request_id: decodeURIComponent(jitRenewMatch[2]),
        cluster_id: decodeURIComponent(jitRenewMatch[1]),
        not_after: Math.floor(Date.now() / 1000) + 300,
        renewed_bindings: [],
        message: "JIT request renewed",
      })
    }

    if (path === `${API_BASE}/metadata` && method === "GET") {
      return sendJson(res, 200, { regions: MOCK_METADATA_REGIONS })
    }

    const collectionMatch = path.match(new RegExp(`^${API_BASE}/clusters/[^/]+/nodes(?:/([^/]+))?(?:/bootstrapSecret)?$`))
    if (collectionMatch) {
      const itemName = collectionMatch[1]
      const collection = state.nodes
      const kind = "NodeList"

      if (path.endsWith("/bootstrapSecret")) {
        if (method === "POST") {
          return sendJson(res, 200, {
            name: itemName,
            ip: "10.0.0.99",
            clusterDNS: "10.45.0.10",
            caCert: "-----BEGIN CERTIFICATE-----\nMOCKCA\n-----END CERTIFICATE-----",
            certPairs: {
              kubelet: { "tls.crt": "MOCKCERT", "tls.key": "MOCKKEY" },
              controllerManager: { "tls.crt": "MOCKCERT", "tls.key": "MOCKKEY" },
              scheduler: { "tls.crt": "MOCKCERT", "tls.key": "MOCKKEY" },
            },
          })
        }
        return sendJson(res, 404, { message: "Not found" })
      }

      if (!itemName) {
        if (method === "GET") {
          return sendJson(res, 200, { apiVersion: API_VERSION, kind, items: collection })
        }
        if (method === "POST") {
          const body = JSON.parse((await readBody(req)).toString("utf8")) as MockK8sObject
          body.metadata = { ...(body.metadata ?? {}), etag: `etag-${Date.now()}` }
          body.status = { ...(body.status ?? {}), ready: true }
          collection.push(body)
          return sendJson(res, 200, body)
        }
      }

      const index = collection.findIndex((item) => item.metadata?.name === itemName)
      if (index === -1) {
        return sendJson(res, 404, { message: `node ${itemName} not found` })
      }

      if (method === "GET") {
        return sendJson(res, 200, collection[index])
      }

      if (method === "PUT") {
        const body = JSON.parse((await readBody(req)).toString("utf8")) as MockK8sObject
        const etag = req.headers["if-match"]
        if (!etag || collection[index].metadata?.etag !== etag) {
          return sendJson(res, 409, { message: "Optimistic concurrency conflict: current etag differs from If-Match" })
        }
        collection[index] = {
          ...collection[index],
          ...body,
          metadata: { ...(collection[index].metadata ?? {}), name: itemName, etag },
        }
        return sendJson(res, 200, collection[index])
      }

      if (method === "DELETE") {
        collection.splice(index, 1)
        res.writeHead(204)
        return res.end()
      }
    }

    return sendJson(res, 200, { ok: true, path, method })
  }
}