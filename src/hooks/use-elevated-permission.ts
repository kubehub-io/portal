"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import * as controlPlane from "@/lib/api/control-plane"

/** Details of an elevated permission request, for the approving UI. */
export function useElevatedPermissionStatus(clusterName: string | null, requestId: string | null) {
  return useQuery({
    queryKey: ["elevated-permission-status", clusterName, requestId],
    queryFn: () => controlPlane.statusElevatedPermission(clusterName!, requestId!),
    enabled: !!clusterName && !!requestId,
    retry: 1,
  })
}

export function useApproveElevatedPermission() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (vars: {
      clusterName: string
      requestId: string
      req: controlPlane.ElevatedPermissionApproveRequest
    }) => controlPlane.approveElevatedPermission(vars.clusterName, vars.requestId, vars.req),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["elevated-permission-status"] })
    },
  })
}
