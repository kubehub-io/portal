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

interface MockElevatedPermission {
  id: string
  clusterName: string
  source: string
  tenantId: string
  userId: string
  serviceAccount: string
  role?: string
  clusterRole?: string
  namespace?: string
  /** Unix seconds. */
  expiresAt: number
  approved: boolean
  validFor?: string
  maxRenew?: number
  approvedAt?: number
  notAfter?: number
}

interface MockState {
  clusters: MockCluster[]
  nodes: MockK8sObject[]
  personalAccessTokens: MockPersonalAccessToken[]
  elevatedPermissions: MockElevatedPermission[]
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
    elevatedPermissions: [],
  }
}

/** Find the request, or synthesize a pending one so any deep link works in dev. */
function mockElevatedPermission(state: MockState, clusterName: string, id: string): MockElevatedPermission {
  let request = state.elevatedPermissions.find((r) => r.id === id && r.clusterName === clusterName)
  if (!request) {
    request = {
      id,
      clusterName,
      source: "mock-agent",
      tenantId: "mock-tenant",
      userId: "mock-user",
      serviceAccount: "default/mock-sa",
      role: "mock-reader",
      namespace: "default",
      expiresAt: Math.floor(Date.now() / 1000) + 600,
      approved: false,
    }
    state.elevatedPermissions.push(request)
  }
  return request
}

function elevatedPermissionStatus(request: MockElevatedPermission) {
  const now = Math.floor(Date.now() / 1000)
  const expired = !request.approved && request.expiresAt <= now
  const [saNamespace = "", saName = ""] = request.serviceAccount.split("/")
  return {
    id: request.id,
    cluster_id: request.clusterName,
    cluster_name: request.clusterName,
    state: request.approved ? "approved" : expired ? "expired" : "pending",
    approved: request.approved,
    request: {
      source: request.source,
      tenant_id: request.tenantId,
      user_id: request.userId,
      service_account: request.serviceAccount,
      service_account_name: saName,
      service_account_namespace: saNamespace,
    },
    permission: {
      role: request.role ?? "",
      cluster_role: request.clusterRole ?? "",
      namespace: request.namespace ?? "",
      binding_kind: request.namespace ? "RoleBinding" : "ClusterRoleBinding",
      ...(request.namespace ? { role_binding_name: `jit-${request.id}-${request.namespace}` } : {}),
      ...(!request.namespace ? { cluster_role_binding_name: `jit-${request.id}` } : {}),
    },
    requested_at: new Date((request.expiresAt - 600) * 1000).toISOString(),
    expires_at: new Date(request.expiresAt * 1000).toISOString(),
    ...(request.approved
      ? {
          approved_at: request.approvedAt,
          not_after: request.notAfter,
          valid_for: 300,
          max_renew: request.maxRenew ?? 0,
          approver: "mock-approver",
          bindings: request.namespace
            ? [{ kind: "RoleBinding", name: `jit-${request.id}-${request.namespace}`, namespace: request.namespace }]
            : [{ kind: "ClusterRoleBinding", name: `jit-${request.id}`, namespace: "" }],
        }
      : {}),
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

    const elevatedCreateMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/elevatedPermission$`))
    if (elevatedCreateMatch && method === "POST") {
      const name = decodeURIComponent(elevatedCreateMatch[1])
      const cluster = state.clusters.find((c) => c.metadata?.name === name)
      if (!cluster) return sendJson(res, 404, { message: `Cluster ${name} not found` })
      const body = JSON.parse((await readBody(req)).toString("utf8")) as Record<string, unknown>
      const id = String(body.requestId ?? `mock-${Date.now()}`)
      const request: MockElevatedPermission = {
        id,
        clusterName: name,
        source: String(body.source ?? ""),
        tenantId: String(body.tenantId ?? ""),
        userId: String(body.userId ?? ""),
        serviceAccount: String(body.serviceAccount ?? ""),
        role: typeof body.role === "string" ? body.role : undefined,
        clusterRole: typeof body.clusterRole === "string" ? body.clusterRole : undefined,
        namespace: typeof body.namespace === "string" ? body.namespace : undefined,
        expiresAt: Math.floor(Date.now() / 1000) + 600,
        approved: false,
      }
      state.elevatedPermissions.push(request)
      return sendJson(res, 201, {
        id,
        cluster_id: name,
        status: "pending",
        expires_at: new Date(request.expiresAt * 1000).toISOString(),
      })
    }

    const elevatedStatusMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/elevatedPermission/([^/]+)/status$`))
    if (elevatedStatusMatch && method === "GET") {
      const name = decodeURIComponent(elevatedStatusMatch[1])
      const id = decodeURIComponent(elevatedStatusMatch[2])
      return sendJson(res, 200, elevatedPermissionStatus(mockElevatedPermission(state, name, id)))
    }

    const elevatedApproveMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/elevatedPermission/([^/]+)/approve$`))
    if (elevatedApproveMatch && method === "POST") {
      const name = decodeURIComponent(elevatedApproveMatch[1])
      const request = mockElevatedPermission(state, name, decodeURIComponent(elevatedApproveMatch[2]))
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as {
        validFor?: string
        maxRenew?: number
      }
      request.approved = true
      request.validFor = body.validFor ?? "5m"
      request.maxRenew = body.maxRenew ?? 3
      request.approvedAt = Math.floor(Date.now() / 1000)
      request.notAfter = request.approvedAt + 300
      return sendJson(res, 200, {
        id: request.id,
        status: "approved",
        details: {
          source: request.source,
          tenant_id: request.tenantId,
          cluster_id: name,
          service_account: request.serviceAccount,
          role: request.role ?? "",
          namespace: request.namespace ?? "",
          cluster_role: request.clusterRole ?? "",
          valid_for: request.validFor,
          max_renew: String(request.maxRenew),
        },
        ...(request.namespace
          ? { role_binding_name: `jit-${request.id}-${request.namespace}` }
          : { cluster_role_binding_name: `jit-${request.id}` }),
      })
    }

    const elevatedRenewMatch = path.match(new RegExp(`^${API_BASE}/clusters/([^/]+)/elevatedPermission/([^/]+)/renew$`))
    if (elevatedRenewMatch && method === "POST") {
      const request = mockElevatedPermission(
        state,
        decodeURIComponent(elevatedRenewMatch[1]),
        decodeURIComponent(elevatedRenewMatch[2]),
      )
      request.notAfter = Math.floor(Date.now() / 1000) + 300
      return sendJson(res, 200, {
        id: request.id,
        cluster_id: request.clusterName,
        not_after: request.notAfter,
        renewed_bindings: request.namespace ? [`RoleBinding/jit-${request.id}-${request.namespace}`] : [`ClusterRoleBinding/jit-${request.id}`],
        message: "Elevated permission renewed",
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