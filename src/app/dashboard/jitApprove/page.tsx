"use client"

import { Suspense } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { JitApproveDialog } from "@/components/jit/jit-approve-dialog"

function JitApproveContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get("requestToken")

  // Closing the flyout (cancel or done) leaves this page so the signed token
  // is dropped from the URL and history entry.
  const handleClose = () => router.replace("/dashboard")

  if (!token) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">JIT approval</h2>
          <p className="text-muted-foreground">
            This link is missing its JIT request token. Open the link provided by the requesting
            application.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/dashboard">Go to dashboard</Link>
        </Button>
      </div>
    )
  }

  return (
    <>
      <div className="space-y-2">
        <h2 className="text-2xl font-bold tracking-tight">JIT approval</h2>
        <p className="text-muted-foreground">Review the permission request to continue.</p>
      </div>
      <JitApproveDialog key={token} token={token} open onClose={handleClose} />
    </>
  )
}

export default function JitApprovePage() {
  return (
    <Suspense fallback={null}>
      <JitApproveContent />
    </Suspense>
  )
}
