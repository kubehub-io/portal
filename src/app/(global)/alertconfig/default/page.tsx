"use client"

import Link from "next/link"
import { NotificationSettingsForm } from "@/components/monitoring/notification-settings-form"
import { ChevronLeft } from "lucide-react"

export default function AlertConfigDetailPage() {
  const name = "default"

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/alertconfig"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Notification settings
        </Link>
        <h2 className="text-2xl font-bold tracking-tight">{name}</h2>
        <p className="text-muted-foreground">Routing and receivers for firing alerts</p>
      </div>

      <NotificationSettingsForm />
    </div>
  )
}
