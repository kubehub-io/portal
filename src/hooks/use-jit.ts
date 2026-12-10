"use client"

import { useMutation, useQuery } from "@tanstack/react-query"
import * as controlPlane from "@/lib/api/control-plane"

export function useSignJITRequest() {
  return useMutation({
    mutationFn: (vars: { clusterName: string; req: controlPlane.JITRequestSignRequest }) =>
      controlPlane.signJITRequest(vars.clusterName, vars.req),
  })
}

export function useApproveJITRequest() {
  return useMutation({
    mutationFn: (vars: { clusterName: string; req: controlPlane.JITRequestApproveRequest }) =>
      controlPlane.approveJITRequest(vars.clusterName, vars.req),
  })
}

export function useJITRequestStatus(clusterName: string | null, requestId: string | null) {
  return useQuery({
    queryKey: ["jit-request-status", clusterName, requestId],
    queryFn: () => controlPlane.statusJITRequest(clusterName!, requestId!),
    enabled: !!clusterName && !!requestId,
    retry: 1,
  })
}

export function useRenewJITRequest() {
  return useMutation({
    mutationFn: (vars: {
      clusterName: string
      requestId: string
      req: controlPlane.JITRequestRenewRequest
    }) => controlPlane.renewJITRequest(vars.clusterName, vars.requestId, vars.req),
  })
}
