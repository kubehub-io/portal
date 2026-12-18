"use client"

import { useEffect, useState } from "react"
import { useAuth } from "@/hooks/use-auth"
import { Sidebar } from "@/components/layout/sidebar"
import { WorkbenchBar, WorkbenchPanel } from "@/components/layout/workbench-dock"
import { Button } from "@/components/ui/button"
import { useTheme } from "@/components/theme-provider"
import { SettingsFlyout } from "@/components/monitoring/settings-flyout"
import { AlertWarningButton } from "@/components/monitoring/alert-warning-button"
import { getConfig } from "@/lib/config"
import { LogOut, Sun, Moon, Monitor, Activity, ChevronLeft, ChevronRight } from "lucide-react"
import { redirect } from "next/navigation"
import { SetupPrompts } from "@/components/layout/setup-prompts"
import { stashReturnUrl } from "@/lib/auth/return-url"

const nextTheme: Record<string, "light" | "dark" | "system"> = {
  system: "light",
  light: "dark",
  dark: "system",
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme()

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setTheme(nextTheme[theme])}
      title={`Theme: ${theme}`}
    >
      {theme === "system" ? (
        <Monitor className="h-4 w-4" />
      ) : theme === "dark" ? (
        <Moon className="h-4 w-4" />
      ) : (
        <Sun className="h-4 w-4" />
      )}
    </Button>
  )
}

export function MonitoringButton() {
  const [persesUrl, setPersesUrl] = useState<string | null>(null)

  useEffect(() => {
    getConfig()
      .then((cfg) => setPersesUrl(cfg.monitoringConfig?.perses ?? null))
      .catch(() => setPersesUrl(null))
  }, [])

  if (!persesUrl) return null

  return (
    <Button variant="ghost" size="sm" asChild>
      <a href={persesUrl} target="_blank" rel="noopener noreferrer">
        <Activity className="h-4 w-4 mr-2" />
        Monitoring
      </a>
    </Button>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, clearTokens } = useAuth()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    )
  }

  if (!isAuthenticated) {
    // Preserve deep links (e.g. /dashboard/jitApprove?clusterName=…&requestId=…) across
    // the Keycloak redirect; the auth callback sends the user back here.
    stashReturnUrl()
    redirect("/")
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar collapsed={sidebarCollapsed} />
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-14 items-center justify-between border-b px-6">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="hidden h-8 w-8 text-muted-foreground md:inline-flex"
              onClick={() => setSidebarCollapsed((value) => !value)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </Button>
            <h1 className="text-lg font-semibold">KubeHub Dashboard</h1>
          </div>
          <div className="flex items-center gap-2">
            <AlertWarningButton />
            <ThemeToggle />
            <MonitoringButton />
            <Button variant="ghost" size="sm" onClick={clearTokens}>
              <LogOut className="h-4 w-4 mr-2" />
              Logout
            </Button>
            <SettingsFlyout />
          </div>
        </header>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <main className="min-h-0 flex-1 overflow-auto p-6">{children}</main>
          <WorkbenchPanel />
        </div>
        <WorkbenchBar />
      </div>
      <SetupPrompts />
    </div>
  )
}
