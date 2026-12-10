"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import * as controlPlane from "@/lib/api/control-plane"
import { useAuthStore } from "@/stores/auth-store"

export const PERSONAL_ACCESS_TOKENS_QUERY_KEY = ["personalAccessTokens"] as const

export function usePersonalAccessTokens() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  return useQuery({
    queryKey: PERSONAL_ACCESS_TOKENS_QUERY_KEY,
    queryFn: controlPlane.listPersonalAccessTokens,
    enabled: isAuthenticated,
    retry: 1,
  })
}

export function useCreatePersonalAccessToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (req: controlPlane.PersonalAccessTokenCreateRequest) =>
      controlPlane.createPersonalAccessToken(req),
    onSuccess: () => qc.invalidateQueries({ queryKey: PERSONAL_ACCESS_TOKENS_QUERY_KEY }),
  })
}

export function useRevokePersonalAccessToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (tokenID: string) => controlPlane.revokePersonalAccessToken(tokenID),
    onSuccess: () => qc.invalidateQueries({ queryKey: PERSONAL_ACCESS_TOKENS_QUERY_KEY }),
  })
}
