import { authFetch, asItemList } from "@/lib/api/http"
import type {
  AuthenticationProfile,
  AuthorizationProfile,
  Cluster,
} from "@/stores/cluster-store"

export type {
  AuthenticationExpressionRule,
  AuthenticationProfile,
  AuthorizationProfile,
  ClaimMapping,
  ClaimMappings,
  ComponentProfile,
  ExtraClaimMapping,
  OpenIDIssuer,
  OpenIDProvider,
  RBACRoleBinding,
  RBACRoleRef,
  RBACSubject,
} from "@/stores/cluster-store"

// ── Metadata ──────────────────────────────────────────────

export interface MetadataResponse {
  regions: string[]
}

export async function getMetadata(): Promise<MetadataResponse> {
  const res = await authFetch("/apis/v202611/metadata")
  return res.json()
}

// ── Clusters ──────────────────────────────────────────────

export async function listClusters(): Promise<Cluster[]> {
  const res = await authFetch("/apis/v202611/clusters")
  return asItemList<Cluster>(res)
}

export async function getCluster(name: string): Promise<Cluster> {
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(name)}`)
  return res.json()
}

export async function getClusterETag(name: string): Promise<{ cluster: Cluster; etag?: string }> {
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(name)}`)
  const cluster: Cluster = await res.json()
  const etag = cluster.metadata.etag
  return { cluster, etag }
}

export interface MonitoringProfile {
  enabled?: boolean
}

export interface ManagedControllerProfile {
  enabledControllers?: string[]
}

export interface AgentProfile {
  /** Enabling it requires agent-sandbox in managedControllerProfile.enabledControllers. */
  enabled?: boolean
}

export interface StorageProfile {
  backend?: string
}

export interface Network {
  podCIDR?: string
  serviceCIDR?: string
  kubeDNSServiceIP?: string
  cni?: string
}

export interface ClusterSpecPatch {
  region?: string
  network?: Network
  storageProfile?: StorageProfile
  monitoringProfile?: MonitoringProfile
  managedControllerProfile?: ManagedControllerProfile
  agentProfile?: AgentProfile
  authentication?: AuthenticationProfile
  authorization?: AuthorizationProfile
}

export interface CreateClusterRequest {
  metadata?: { name: string }
  spec?: ClusterSpecPatch
}

export async function createCluster(req: CreateClusterRequest): Promise<Cluster> {
  const res = await authFetch("/apis/v202611/clusters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  })
  return res.json()
}

export async function updateCluster(name: string, req: CreateClusterRequest, etag?: string): Promise<Cluster> {
  const headers: Record<string, string> = { "Content-Type": "application/json" }
  if (etag) headers["If-Match"] = etag
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(name)}`, {
    method: "PUT",
    headers,
    body: JSON.stringify(req),
  })
  return res.json()
}

export async function deleteCluster(name: string, etag?: string, force?: boolean): Promise<void> {
  const headers: Record<string, string> = {}
  if (etag) {
    headers["If-Match"] = etag
  } else {
    const { etag: fetchedEtag } = await getClusterETag(name)
    if (fetchedEtag) headers["If-Match"] = fetchedEtag
  }
  let url = `/apis/v202611/clusters/${encodeURIComponent(name)}`
  if (force) {
    url += `?forceDelete=true`
  }
  await authFetch(url, {
    method: "DELETE",
    headers,
  })
}

export async function startCluster(name: string): Promise<Cluster> {
  const { cluster, etag } = await getClusterETag(name)
  return updateCluster(name, { metadata: { name: cluster.metadata.name }, spec: { ...cluster.spec } }, etag)
}

export async function reconcileCluster(name: string): Promise<Cluster> {
  const { cluster, etag } = await getClusterETag(name)
  return updateCluster(name, { metadata: { name: cluster.metadata.name }, spec: { ...cluster.spec } }, etag)
}

export async function downloadKubeconfig(name: string, certbased = false): Promise<string> {
  const res = await authFetch(
    `/apis/v202611/clusters/${encodeURIComponent(name)}/downloadkubeconfig?certbased=${certbased}`,
    { method: "POST" },
  )
  const data = await res.json()
  return data.kubeconfig
}

// ── Node Join Token ──────────────────────────────────────

export interface NodeJoinTokenResponse {
  nodeJoinToken: string
  token_type?: string
  expires_in: number
  scope?: string
}

export async function issueNodeJoinToken(clusterName: string): Promise<NodeJoinTokenResponse> {
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodeJoinToken`, {
    method: "POST",
  })
  return res.json()
}

export interface NodeReconcileTokenResponse {
  nodeReconcileToken: string
  token_type?: string
  expires_in: number
  scope?: string
}

export async function issueNodeReconcileToken(clusterName: string, nodeName: string): Promise<NodeReconcileTokenResponse> {
  const res = await authFetch(
    `/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodes/${encodeURIComponent(nodeName)}/nodeReconcileToken`,
    { method: "POST" },
  )
  return res.json()
}

// ── Operations (shared by Cluster and Node) ──────────────

export interface OperationError {
  code?: string
  message?: string
}

export interface OperationStatus {
  operationName?: string
  stepName?: string
  startedOn?: string
  finishedAt?: string
  operation?: string
  state?: "RUNNING" | "COMPLETED" | "FAILED"
  error?: OperationError
}

// ── Nodes ────────────────────────────────────────────────

export interface NodeMetadata {
  name: string
  etag?: string
}

export interface NodeInfo {
  ipv4?: string
  ciliumIp?: string
  labels?: Record<string, string>
}

export interface CPU {
  model?: string
  cores?: number
}

export interface Memory {
  total_in_mb?: number
}

export interface HardwareInfo {
  cpus?: CPU[]
  memory?: Memory
  isVirtual?: boolean
}

export interface NodeSpec {
  os?: string
  arch?: string
  meta?: NodeInfo
  hardware?: HardwareInfo
  annotations?: Record<string, string>
  taints?: Array<{ key?: string; value?: string; effect?: string }>
}

export interface NodeStatus {
  ready?: boolean
  lastOperation?: OperationStatus
}

export interface Node {
  apiVersion?: string
  kind?: string
  metadata: NodeMetadata
  spec: NodeSpec
  status: NodeStatus
}

export type ControlPlaneNode = Node

export async function listControlPlaneNodes(clusterName: string): Promise<Node[]> {
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodes`)
  return asItemList<Node>(res)
}

export async function registerNode(clusterName: string, name: string, ip: string): Promise<Node> {
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      metadata: { name },
      spec: { meta: { ipv4: ip } },
    }),
  })
  return res.json()
}

export const createNode = registerNode

export interface ServiceBackend {
  serviceName?: string
  namespace?: string
  port?: number
}

export async function getNode(clusterName: string, nodeName: string): Promise<Node> {
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodes/${encodeURIComponent(nodeName)}`)
  return res.json()
}

export async function updateNode(clusterName: string, nodeName: string, spec: NodeSpec, etag: string): Promise<Node> {
  const res = await authFetch(`/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodes/${encodeURIComponent(nodeName)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "If-Match": etag,
    },
    body: JSON.stringify({ spec }),
  })
  return res.json()
}

export async function deleteNode(clusterName: string, nodeName: string, etag?: string): Promise<void> {
  const headers: Record<string, string> = {}
  if (etag) headers["If-Match"] = etag
  await authFetch(`/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodes/${encodeURIComponent(nodeName)}`, {
    method: "DELETE",
    headers,
  })
}

// ── Bootstrap Secret ─────────────────────────────────────

export interface CertPair {
  "tls.crt"?: string
  "tls.key"?: string
}

export interface CertPairCollection {
  kubelet?: CertPair
  controllerManager?: CertPair
  scheduler?: CertPair
}

export interface BootstrapSecretResponse {
  name?: string
  ip?: string
  clusterDNS?: string
  caCert?: string
  certPairs?: CertPairCollection
  componentConfig?: ComponentConfigCollection
}

export interface ComponentConfig {
  featureGates?: Record<string, boolean>
  runtimeConfig?: Record<string, boolean>
}

export interface ComponentConfigCollection {
  [component: string]: ComponentConfig
}

export async function bootstrapNode(clusterName: string, nodeName: string): Promise<BootstrapSecretResponse> {
  const res = await authFetch(
    `/apis/v202611/clusters/${encodeURIComponent(clusterName)}/nodes/${encodeURIComponent(nodeName)}/bootstrapSecret`,
    { method: "POST" },
  )
  return res.json()
}

// ── Personal Access Tokens ───────────────────────────────

export type PersonalAccessTokenPermission =
  | "cluster:create"
  | "cluster:read"
  | "cluster:update"
  | "cluster:delete"
  | "cluster:downloadKubeconfig"
  | "node:create"
  | "node:read"
  | "node:update"
  | "node:delete"
  | "node:bootstrap"
  | "nodeJoinToken:create"
  | "nodeReconcileToken:create"

export const PERSONAL_ACCESS_TOKEN_PERMISSIONS: readonly PersonalAccessTokenPermission[] = [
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

export interface PersonalAccessTokenInfo {
  id: string
  name: string
  permissions?: PersonalAccessTokenPermission[]
  createdAt?: string
  expiresAt?: string | null
  revokedAt?: string | null
}

export interface PersonalAccessTokenCreateRequest {
  name: string
  /**
   * Requested token capabilities. Omit to grant all currently supported PAT
   * permissions. Explicit values restrict the token to matching routes.
   */
  permissions?: PersonalAccessTokenPermission[]
  /** Optional expiration timestamp. Omit for a token that remains valid until revoked. */
  expiresAt?: string
}

export interface PersonalAccessTokenCreateResponse {
  id: string
  name: string
  /** The token secret. Returned only in this response. */
  token: string
  token_type?: string
  permissions?: PersonalAccessTokenPermission[]
  createdAt?: string
  expiresAt?: string | null
}

export async function listPersonalAccessTokens(): Promise<PersonalAccessTokenInfo[]> {
  const res = await authFetch("/apis/v202611/personalAccessTokens")
  return asItemList<PersonalAccessTokenInfo>(res)
}

export async function createPersonalAccessToken(
  req: PersonalAccessTokenCreateRequest,
): Promise<PersonalAccessTokenCreateResponse> {
  const res = await authFetch("/apis/v202611/personalAccessTokens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  })
  return res.json()
}

export async function revokePersonalAccessToken(tokenID: string): Promise<void> {
  await authFetch(`/apis/v202611/personalAccessTokens/${encodeURIComponent(tokenID)}`, {
    method: "DELETE",
  })
}

// ── Elevated Permissions ──────────────────────────────────

export interface ElevatedPermissionCreateRequest {
  /** Requesting client application (`azp` claim), trusted as provided in the payload. */
  source: string
  tenantId: string
  /** ServiceAccount that receives the permission, in "{namespace}/{name}" format. */
  serviceAccount: string
  userId: string
  clusterId?: string
  role?: string
  namespace?: string
  clusterRole?: string
  requestId?: string
}

export interface ElevatedPermissionCreateResponse {
  id: string
  cluster_id: string
  status: "pending"
  expires_at: string
}

export async function createElevatedPermission(
  clusterName: string,
  req: ElevatedPermissionCreateRequest,
): Promise<ElevatedPermissionCreateResponse> {
  const res = await authFetch(
    `/apis/v202611/clusters/${encodeURIComponent(clusterName)}/elevatedPermission`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    },
  )
  return res.json()
}

export interface ElevatedPermissionApproveRequest {
  /** Go duration syntax such as "5m", "10m", "1h". Defaults to 5m server-side when omitted. */
  validFor?: string
  /**
   * How many times the grant may be renewed after the initial window.
   * Per the swagger schema, omit or 0 for the server default of 3.
   */
  maxRenew?: number
}

/** Grant details reconstructed server-side from the verified stored request. */
export interface ElevatedPermissionApproveDetails {
  source?: string
  tenant_id?: string
  cluster_id?: string
  service_account?: string
  role?: string
  namespace?: string
  cluster_role?: string
  valid_for?: string
  max_renew?: string
}

export interface ElevatedPermissionApproveResponse {
  id: string
  status: "approved"
  details?: ElevatedPermissionApproveDetails
  role_binding_name?: string
  cluster_role_binding_name?: string
}

export async function approveElevatedPermission(
  clusterName: string,
  requestId: string,
  req: ElevatedPermissionApproveRequest = {},
): Promise<ElevatedPermissionApproveResponse> {
  const res = await authFetch(
    `/apis/v202611/clusters/${encodeURIComponent(clusterName)}/elevatedPermission/${encodeURIComponent(requestId)}/approve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    },
  )
  return res.json()
}

/** Who is requesting the elevated permission. */
export interface ElevatedPermissionRequester {
  source: string
  tenant_id?: string
  user_id?: string
  /** "{namespace}/{serviceAccountName}" */
  service_account: string
  service_account_name: string
  service_account_namespace: string
}

/** What permission is being requested. */
export interface ElevatedPermissionGrant {
  role?: string
  cluster_role?: string
  namespace?: string
  binding_kind?: "RoleBinding" | "ClusterRoleBinding" | "RoleBinding+ClusterRoleBinding"
  role_binding_name?: string
  cluster_role_binding_name?: string
}

export interface ElevatedPermissionBinding {
  kind: string
  name: string
  namespace?: string
}

export interface ElevatedPermissionStatusResponse {
  id: string
  cluster_id: string
  cluster_name: string
  state: "pending" | "approved" | "expired"
  approved: boolean
  /** True when the bindings could not be read, so state came from the request expiry alone. */
  approval_unknown?: boolean
  request: ElevatedPermissionRequester
  permission: ElevatedPermissionGrant
  requested_at?: string
  expires_at?: string
  approved_at?: number
  not_after?: number
  valid_for?: number
  max_renew?: number
  max_valid_until?: number
  approver?: string
  bindings?: ElevatedPermissionBinding[]
}

export async function statusElevatedPermission(
  clusterName: string,
  requestId: string,
): Promise<ElevatedPermissionStatusResponse> {
  const res = await authFetch(
    `/apis/v202611/clusters/${encodeURIComponent(clusterName)}/elevatedPermission/${encodeURIComponent(requestId)}/status`,
  )
  return res.json()
}

export interface ElevatedPermissionRenewResponse {
  id: string
  cluster_id: string
  not_after: number
  renewed_bindings: string[]
  missing_bindings?: string[]
  role_binding_name?: string
  cluster_role_binding_name?: string
  message: string
}

export async function renewElevatedPermission(
  clusterName: string,
  requestId: string,
): Promise<ElevatedPermissionRenewResponse> {
  const res = await authFetch(
    `/apis/v202611/clusters/${encodeURIComponent(clusterName)}/elevatedPermission/${encodeURIComponent(requestId)}/renew`,
    { method: "POST" },
  )
  return res.json()
}

// ── API Error ────────────────────────────────────────────

export interface ApiError {
  error: {
    code: string
    message: string
  }
}
