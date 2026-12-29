"use client"

import { useMemo } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import * as monitoring from "@/lib/api/monitoring"
import { decodeToken } from "@/lib/auth/pkce"
import { useAuthStore } from "@/stores/auth-store"

/** Alerts change slowly, so poll every two minutes. */
const ALERTS_REFRESH_MS = 120_000

export function useAlerts(options?: { refetchInterval?: number; enabled?: boolean }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return useQuery({
    queryKey: ["monitoring", "alerts"],
    queryFn: () => monitoring.listAlerts(),
    enabled: (options?.enabled ?? true) && isAuthenticated,
    refetchInterval: options?.refetchInterval ?? ALERTS_REFRESH_MS,
    // Keep polling while the tab is in the background: refetchOnWindowFocus is
    // disabled globally, so otherwise the list would freeze at first load.
    refetchIntervalInBackground: true,
    retry: 1,
  })
}

/**
 * Dismiss an alert by creating a silence matching its labels. The silenced
 * alert comes back as suppressed, so it drops out of the active list once
 * the alerts query refetches.
 */
export function useDismissAlert() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (alert: monitoring.Alert) => {
      const { accessToken } = useAuthStore.getState()
      const claims = accessToken ? decodeToken(accessToken) : null
      const createdBy =
        (typeof claims?.email === "string" && claims.email) ||
        (typeof claims?.preferred_username === "string" && claims.preferred_username) ||
        (typeof claims?.sub === "string" && claims.sub) ||
        "portal-user"
      return monitoring.createSilence(monitoring.silenceForAlert(alert, { createdBy }))
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["monitoring", "alerts"] }),
  })
}

/** Alerts that are currently firing, i.e. not suppressed and not resolved. */
export function useActiveAlerts(options?: { refetchInterval?: number }) {
  const query = useAlerts(options)
  const alerts = useMemo(
    () => (query.data ?? []).filter((a) => monitoring.isAlertActive(a)),
    [query.data],
  )
  return { ...query, alerts }
}

export function useRuleNamespaces(options?: { enabled?: boolean }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return useQuery({
    queryKey: ["monitoring", "rules"],
    queryFn: () => monitoring.listRuleNamespaces(),
    enabled: (options?.enabled ?? true) && isAuthenticated,
    retry: 1,
  })
}

export function useRules(namespace: string | null) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return useQuery({
    queryKey: ["monitoring", "rules", namespace],
    queryFn: () => monitoring.getRules(namespace!),
    enabled: !!namespace && isAuthenticated,
    retry: 1,
  })
}

export function useSaveRules() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      namespace,
      rules,
    }: {
      namespace: string
      rules: monitoring.CreateRuleRequest
    }) => monitoring.putRules(namespace, rules),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["monitoring", "rules"] }),
  })
}

export function useDeleteRules() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ namespace }: { namespace: string }) => monitoring.deleteRules(namespace),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["monitoring", "rules"] }),
  })
}

export function useAlertmanagerConfig() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return useQuery({
    queryKey: ["monitoring", "alertconfig"],
    queryFn: () => monitoring.getAlertmanagerConfig(),
    enabled: isAuthenticated,
    retry: 1,
  })
}

export function useSaveAlertmanagerConfig() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ config }: { config: monitoring.AlertmanagerConfig }) =>
      monitoring.putAlertmanagerConfig(config),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["monitoring", "alertconfig"] }),
  })
}
