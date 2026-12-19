import { create } from "zustand"
import { useWorkbenchStore } from "@/stores/workbench-store"

const ACTIVE_CLUSTER_KEY = "kubehub:activeCluster"

interface ClusterMetadata {
  name: string
  etag?: string
}

/**
 * Authentication/authorization profiles from swagger/controlplane-v202611.yaml
 * (`AuthenticationProfile`, `AuthorizationProfile` and their nested schemas).
 * When supplied on cluster update, each replaces the existing profile.
 */
export interface AuthenticationProfile {
  oidcProviders?: OpenIDProvider[]
}

export interface OpenIDProvider {
  name: string
  issuer: OpenIDIssuer
  claimValidationRules?: AuthenticationExpressionRule[]
  claimMappings: ClaimMappings
  userValidationRules?: AuthenticationExpressionRule[]
}

export interface OpenIDIssuer {
  url: string
  discoveryURL?: string
  certificateAuthority?: string
  audiences: string[]
  audienceMatchPolicy?: "MatchAny"
}

export interface AuthenticationExpressionRule {
  expression: string
  message?: string
}

export interface ClaimMappings {
  username: ClaimMapping
  groups?: ClaimMapping
  uid?: ClaimMapping
  extra?: ExtraClaimMapping[]
}

export interface ClaimMapping {
  claim?: string
  prefix?: string
  expression?: string
}

export interface ExtraClaimMapping {
  key: string
  valueExpression: string
}

export interface AuthorizationProfile {
  rolebindings?: RBACRoleBinding[]
}

export interface RBACRoleBinding {
  name: string
  namespace?: string
  roleRef: RBACRoleRef
  subjects: RBACSubject[]
}

export interface RBACRoleRef {
  kind: "Role" | "ClusterRole"
  name: string
}

export interface RBACSubject {
  kind: "User" | "Group" | "ServiceAccount"
  name: string
  namespace?: string
}

export interface ComponentProfile {
  id?: string
  version?: string
  dependencies?: string[]
}

interface ClusterSpec {
  region: string
  network: {
    nodePhysicalCIDR?: string
    podCIDR?: string
    serviceCIDR?: string
    kubeDNSServiceIP?: string
    cni?: string
  }
  storageProfile?: { backend?: string }
  monitoringProfile?: { enabled?: boolean }
  managedControllerProfile?: { enabledControllers?: string[] }
  agentProfile?: { enabled?: boolean }
  authentication?: AuthenticationProfile
  authorization?: AuthorizationProfile
}

interface OperationError {
  code?: string
  message?: string
}

interface LastOperation {
  operationName?: string
  stepName?: string
  startedOn?: string
  finishedAt?: string
  operation?: string
  state?: string
  error?: OperationError
}

interface ClusterStatus {
  publicDns: string
  localDnsDomain?: string
  state?: string
  controlPlaneComponents?: Record<string, ComponentProfile>
  addonComponents?: Record<string, ComponentProfile>
  lastOperation?: LastOperation
}

export interface Cluster {
  apiVersion: string
  kind: string
  metadata: ClusterMetadata
  spec: ClusterSpec
  status: ClusterStatus
}

interface ClusterState {
  clusters: Cluster[]
  activeCluster: Cluster | null
  activeNamespace: string
  setClusters: (clusters: Cluster[]) => void
  setActiveCluster: (cluster: Cluster | null) => void
  setActiveNamespace: (ns: string) => void
  hydrate: () => void
}

function loadActiveCluster(): Cluster | null {
  try {
    const raw = localStorage.getItem(ACTIVE_CLUSTER_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function saveActiveCluster(cluster: Cluster | null) {
  try {
    if (cluster) {
      localStorage.setItem(ACTIVE_CLUSTER_KEY, JSON.stringify(cluster))
    } else {
      localStorage.removeItem(ACTIVE_CLUSTER_KEY)
    }
  } catch { }
}

export function isClusterCreating(cluster: Cluster | null): boolean {
  return cluster?.status.state === "Creating"
}

export const useClusterStore = create<ClusterState>((set, get) => ({
  clusters: [],
  activeCluster: null,
  activeNamespace: "__all",

  setClusters: (clusters) => {
    set({ clusters })
    const { activeCluster } = get()
    if (activeCluster) {
      const match = clusters.find((c) => c.metadata.name === activeCluster.metadata.name)
      if (match) {
        saveActiveCluster(match)
        set({ activeCluster: match })
      } else if (clusters.length > 0) {
        // Active cluster was removed (e.g. deleted) — pick the next available one.
        const next = clusters[0]
        saveActiveCluster(next)
        set({ activeCluster: next })
      } else {
        // No clusters left — clear the active selection.
        saveActiveCluster(null)
        set({ activeCluster: null })
      }
    } else if (clusters.length > 0) {
      const saved = loadActiveCluster()
      const match = saved ? clusters.find((c) => c.metadata.name === saved.metadata.name) : null
      const next = match ?? clusters[0]
      saveActiveCluster(next)
      set({ activeCluster: next })
    }
  },

  setActiveCluster: (cluster) => {
    const current = get().activeCluster
    if (current?.metadata.name !== cluster?.metadata.name) {
      // Cluster-scoped panels hold live connections and must not survive a
      // cluster switch (for example, a shell session or an agent stream).
      useWorkbenchStore.getState().close()
    }
    saveActiveCluster(cluster)
    set({ activeCluster: cluster, activeNamespace: "__all" })
  },

  setActiveNamespace: (ns) => {
    set({ activeNamespace: ns })
  },

  hydrate: () => {
    const saved = loadActiveCluster()
    if (saved) {
      set({ activeCluster: saved })
    }
  },
}))
