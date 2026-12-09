"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useClusters } from "@/hooks/use-clusters"
import { useNavAvailability } from "@/hooks/use-nav-availability"
import { useAPIDiscovery } from "@/hooks/use-api-discovery"
import {
  Boxes,
  Loader2,
  PanelLeft,
  Settings2,
  Star,
  EyeOff,
  X,
  type LucideIcon,
} from "lucide-react"
import {
  CUSTOM_RESOURCES_NAV_ITEM,
  NAV_GROUPS,
  availableResourceTypeNavIds,
  getGatewayNavItems,
  getNavItem,
  isNavItemActive,
  resourceTypeFavoriteAvailability,
} from "@/lib/navigation"
import {
  navItemToFavorite,
  useResourceNavStore,
  type FavoriteResource,
} from "@/stores/resource-nav-store"
import { NavCustomizeDialog } from "@/components/layout/nav-customize-dialog"
import { Brand, LogoMark } from "@/components/brand/logo"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"

interface DisplayItem {
  id: string
  label: string
  href: string
  icon: LucideIcon
  /** Shown greyed out because the cluster cannot serve the tab right now. */
  unreachable: boolean
  reason?: string
  tooltip?: string
  customResource?: boolean
}

function hrefPath(href: string): string {
  const idx = href.indexOf("?")
  return idx === -1 ? href : href.slice(0, idx)
}

export function Sidebar({ collapsed }: { collapsed: boolean }) {
  return (
    <Suspense fallback={<SidebarFrame collapsed={collapsed} />}>
      <SidebarContent collapsed={collapsed} />
    </Suspense>
  )
}

function SidebarFrame({ collapsed }: { collapsed: boolean }) {
  return (
    <aside
      className={cn(
        "hidden h-full shrink-0 flex-col border-r bg-sidebar md:flex",
        collapsed ? "w-16" : "w-64",
      )}
    >
      <div
        className={cn(
          "flex h-14 items-center border-b",
          collapsed ? "justify-center px-0" : "gap-2 px-4",
        )}
      >
        {collapsed ? (
          <LogoMark className="h-14 w-auto shrink-0" />
        ) : (
          <Brand markClassName="h-14 w-auto" />
        )}
      </div>
    </aside>
  )
}

function SidebarContent({ collapsed }: { collapsed: boolean }) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { clusters, activeCluster, setActiveCluster, isLoading } = useClusters()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [customizeOpen, setCustomizeOpen] = useState(false)

  const favorites = useResourceNavStore((s) => s.favorites)
  const hidden = useResourceNavStore((s) => s.hidden)
  const hydrate = useResourceNavStore((s) => s.hydrate)
  const toggleFavorite = useResourceNavStore((s) => s.toggleFavorite)
  const toggleHidden = useResourceNavStore((s) => s.toggleHidden)
  const removeFavorite = useResourceNavStore((s) => s.removeFavorite)

  useEffect(() => {
    hydrate()
  }, [hydrate])

  const availability = useNavAvailability()
  const { data: discovery } = useAPIDiscovery()
  const gatewayNavItems = useMemo(
    () => getGatewayNavItems(discovery),
    [discovery],
  )
  const clusterDns = activeCluster?.status.publicDns
  const isClusterStopped = activeCluster?.status?.state?.toLowerCase() === "stopped"

  const isActive = (item: { href: string; id: string }) => {
    const navItem = getNavItem(item.id)
    if (navItem) return isNavItemActive(pathname, navItem)
    if (pathname !== hrefPath(item.href)) return false
    // Pinned resource types share the generic viewer route — match on the type param.
    const expected = new URLSearchParams(item.href.split("?")[1] ?? "").get("type")
    return expected ? searchParams.get("type") === expected : true
  }

  // Resource-type favorites are pinned by API identity; after switching
  // clusters the new cluster may not serve that type at all. Grey those out
  // instead of linking into the generic viewer with nothing selected.
  // `availableIds` is null until discovery loads, so favorites stay enabled
  // rather than flickering disabled on every cluster switch.
  const availableIds = useMemo(() => availableResourceTypeNavIds(discovery), [discovery])

  const favoriteItems: DisplayItem[] = favorites.map((fav: FavoriteResource) => {
    const navItem = getNavItem(fav.id)
    const availability = resourceTypeFavoriteAvailability(fav, availableIds, isClusterStopped)
    const coordinates =
      fav.id.startsWith("crd:") && fav.group && fav.version && fav.kind
        ? `${fav.kind} — ${fav.group}/${fav.version}`
        : undefined
    const tooltip = availability.unreachable && availability.reason
      ? coordinates
        ? `${coordinates} · ${availability.reason}`
        : availability.reason
      : coordinates
    return {
      id: fav.id,
      label: fav.label,
      href: fav.href,
      icon: navItem?.icon ?? Boxes,
      unreachable: availability.unreachable,
      reason: availability.reason,
      tooltip,
    }
  })

  const pinnedIds = new Set(favorites.map((f) => f.id))

  const customResourcesItem: DisplayItem | null = pinnedIds.has(CUSTOM_RESOURCES_NAV_ITEM.id)
    ? null
    : {
        id: CUSTOM_RESOURCES_NAV_ITEM.id,
        label: CUSTOM_RESOURCES_NAV_ITEM.label,
        href: CUSTOM_RESOURCES_NAV_ITEM.href,
        icon: CUSTOM_RESOURCES_NAV_ITEM.icon,
        unreachable: false,
      }

  const groups = NAV_GROUPS.map((group) => {
    const items: DisplayItem[] = []
    for (const item of group.items) {
      if (pinnedIds.has(item.id)) continue
      const status = availability.get(item.id)
      const isHidden = hidden.includes(item.id)
      // A tab gated off by a cluster feature stays out of the sidebar unless pinned.
      if (isHidden || status?.available === false) continue
      items.push({
        id: item.id,
        label: item.label,
        href: item.href,
        icon: item.icon,
        unreachable: status?.unreachable ?? false,
        reason: status?.reason,
      })
    }
    if (group.id === "network") {
      for (const item of gatewayNavItems) {
        items.push({
          id: item.id,
          label: item.label,
          href: item.href,
          icon: item.icon,
          unreachable: isClusterStopped,
          reason: isClusterStopped ? "Cluster is stopped" : undefined,
          customResource: true,
        })
      }
    }
    return { ...group, items }
  }).filter((group) => group.items.length > 0)
  const controlPlaneGroup = groups.find((group) => group.id === "control-plane")
  const otherGroups = groups.filter((group) => group.id !== "control-plane")

  const hiddenCount = hidden.length

  const renderNav = (onNavigate?: () => void) => (
    <nav className="flex-1 overflow-y-auto p-2">
      {controlPlaneGroup && (
        <NavGroup
          group={controlPlaneGroup}
          collapsed={collapsed}
          isActive={isActive}
          onNavigate={onNavigate}
          pinnedIds={pinnedIds}
          toggleFavorite={toggleFavorite}
          toggleHidden={toggleHidden}
        />
      )}

      {favoriteItems.length > 0 && (
        <div className="mb-2">
          {!collapsed && (
            <div className="flex items-center px-2 py-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Favorites
              </span>
            </div>
          )}
          {favoriteItems.map((item) => (
            <NavRow
              key={item.id}
              item={item}
              collapsed={collapsed}
              active={isActive(item)}
              onNavigate={onNavigate}
              onUnpin={() => removeFavorite(item.id)}
              tooltip={item.tooltip}
            />
          ))}
        </div>
      )}

      {otherGroups.map((group) => (
        <NavGroup
          key={group.id}
          group={group}
          collapsed={collapsed}
          isActive={isActive}
          onNavigate={onNavigate}
          pinnedIds={pinnedIds}
          toggleFavorite={toggleFavorite}
          toggleHidden={toggleHidden}
        />
      ))}

    </nav>
  )

  const clusterSelector = (
    <>
      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          Loading clusters...
        </div>
      ) : clusters.length === 0 ? (
        <div className="text-xs text-muted-foreground">No clusters found</div>
      ) : (
        <div className="space-y-1">
          <div className="text-xs font-medium text-muted-foreground">Active Cluster</div>
          <Select
            value={activeCluster?.metadata.name ?? ""}
            onValueChange={(name) => {
              const c = clusters.find((cl) => cl.metadata.name === name)
              if (c) setActiveCluster(c)
            }}
          >
            <SelectTrigger className="h-8 text-xs">
              <SelectValue placeholder="Select cluster" />
            </SelectTrigger>
            <SelectContent>
              {clusters.map((c) => {
                const stopped = c.status?.state?.toLowerCase() === "stopped"
                return (
                  <SelectItem key={c.metadata.name} value={c.metadata.name}>
                    {c.metadata.name}
                    {stopped && <span className="ml-2 text-muted-foreground">(Stopped)</span>}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
          {isClusterStopped ? (
            <div className="flex items-center gap-1.5 pt-1">
              <span className="relative flex h-2 w-2 rounded-full bg-destructive" />
              <span className="text-[10px] text-muted-foreground">Stopped</span>
            </div>
          ) : clusterDns ? (
            <div className="flex items-center gap-1.5 pt-1">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-green-500" />
              </span>
              <span className="truncate text-[10px] text-muted-foreground">{clusterDns}</span>
            </div>
          ) : null}
        </div>
      )}
    </>
  )

  const customizeButton = (
    <div className="border-t p-2">
      <Button
        variant="ghost"
        size="sm"
        className={cn("w-full justify-start gap-2 px-2 text-sm font-normal", collapsed && "justify-center px-0")}
        onClick={() => {
          setCustomizeOpen(true)
          setMobileOpen(false)
        }}
        title={collapsed ? "Customize tabs" : undefined}
      >
        <Settings2 className="h-4 w-4" />
        {!collapsed && (
          <>
            <span className="flex-1 text-left">Customize tabs</span>
            {hiddenCount > 0 && (
              <span className="rounded bg-muted px-1.5 text-[10px] text-muted-foreground">
                {hiddenCount} hidden
              </span>
            )}
          </>
        )}
      </Button>
    </div>
  )

  const customResourcesButton = customResourcesItem ? (
    <div className="border-t px-2 pt-2">
      <NavRow
        item={customResourcesItem}
        collapsed={collapsed}
        active={isActive(customResourcesItem)}
        onNavigate={() => setMobileOpen(false)}
      />
    </div>
  ) : null

  return (
    <TooltipProvider delayDuration={250}>
      <>
      <Button
        variant="ghost"
        size="icon"
        className="fixed left-3 top-3 z-50 h-8 w-8 md:hidden"
        onClick={() => setMobileOpen(true)}
      >
        <PanelLeft className="h-4 w-4" />
      </Button>

      <aside
        className={cn(
          "hidden h-full shrink-0 flex-col border-r bg-sidebar transition-all duration-200 md:flex",
          collapsed ? "w-16" : "w-64",
        )}
      >
        <div
          className={cn(
            "flex h-14 items-center border-b",
            collapsed ? "justify-center px-0" : "gap-2 px-4",
          )}
        >
          {collapsed ? (
            <LogoMark className="h-14 w-auto shrink-0" />
          ) : (
            <Brand markClassName="h-14 w-auto" />
          )}
        </div>

        {!collapsed && <div className="border-b p-3">{clusterSelector}</div>}

        {renderNav()}
        {customResourcesButton}
        {customizeButton}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex h-full w-64 flex-col border-r bg-sidebar shadow-lg">
            <div className="flex h-14 items-center justify-between border-b px-4">
              <div className="flex items-center gap-2">
                <Brand markClassName="h-14 w-auto" />
              </div>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setMobileOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="border-b p-3">{clusterSelector}</div>
            {renderNav(() => setMobileOpen(false))}
            {customResourcesButton}
            {customizeButton}
          </aside>
        </div>
      )}

      <NavCustomizeDialog open={customizeOpen} onOpenChange={setCustomizeOpen} />
      </>
    </TooltipProvider>
  )
}

interface NavRowProps {
  item: DisplayItem
  collapsed: boolean
  active: boolean
  onNavigate?: () => void
  onFavorite?: () => void
  onHide?: () => void
  onUnpin?: () => void
  tooltip?: string
}

function NavGroup({
  group,
  collapsed,
  isActive,
  onNavigate,
  pinnedIds,
  toggleFavorite,
  toggleHidden,
}: {
  group: { id: string; label: string; items: DisplayItem[] }
  collapsed: boolean
  isActive: (item: DisplayItem) => boolean
  onNavigate?: () => void
  pinnedIds: Set<string>
  toggleFavorite: (favorite: Omit<FavoriteResource, "addedAt">) => void
  toggleHidden: (id: string) => void
}) {
  const items = group.items.filter((item) => !pinnedIds.has(item.id))
  if (items.length === 0) return null

  return (
    <div className="mb-2">
      {!collapsed && (
        <div className="px-2 py-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {group.label}
          </span>
        </div>
      )}
      {items.map((item) => (
        <NavRow
          key={item.id}
          item={item}
          collapsed={collapsed}
          active={isActive(item)}
          onNavigate={onNavigate}
          onFavorite={group.id === "control-plane" || item.customResource ? undefined : () => {
            const target = navItemToFavorite(item.id)
            if (target) toggleFavorite(target)
          }}
          onHide={group.id === "control-plane" || item.customResource ? undefined : () => toggleHidden(item.id)}
        />
      ))}
    </div>
  )
}

function NavRow({
  item,
  collapsed,
  active,
  onNavigate,
  onFavorite,
  onHide,
  onUnpin,
  tooltip,
}: NavRowProps) {
  const Icon = item.icon
  const isActive = active && !item.unreachable
  const row = (
    <Button
      variant={isActive ? "secondary" : "ghost"}
      size="sm"
      asChild
      className={cn(
        "w-full justify-start gap-2 px-2 text-sm font-normal",
        collapsed && "justify-center px-0",
        isActive && "bg-accent font-medium",
        // Not pointer-events-none: the row must stay hoverable so the
        // tooltip/title can explain why it is disabled. Navigation is
        // blocked in onClick instead (Slot composes it ahead of the link's).
        item.unreachable && "opacity-50 cursor-not-allowed hover:bg-transparent",
      )}
      title={collapsed ? item.label : item.reason}
      aria-disabled={item.unreachable || undefined}
      tabIndex={item.unreachable ? -1 : undefined}
      onClick={(event) => {
        if (item.unreachable) {
          event.preventDefault()
          return
        }
        onNavigate?.()
      }}
      onAuxClick={(event) => {
        if (item.unreachable) event.preventDefault()
      }}
    >
      <Link href={item.href}>
        <Icon className="h-4 w-4 shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </Link>
    </Button>
  )
  return (
    <div className="group/nav relative">
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>{row}</TooltipTrigger>
          <TooltipContent side="right">{tooltip}</TooltipContent>
        </Tooltip>
      ) : row}

      {!collapsed && (
        <div
          className={cn(
            "absolute right-1 top-1/2 flex -translate-y-1/2 gap-0.5 rounded px-0.5 opacity-0 transition-opacity",
            "group-focus-within/nav:opacity-100 group-hover/nav:opacity-100",
            active ? "bg-accent" : "bg-sidebar",
          )}
        >
          {onUnpin ? (
            <RowAction label={`Unpin ${item.label}`} onClick={onUnpin}>
              <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />
            </RowAction>
          ) : (
            <>
              {onFavorite && (
                <RowAction label={`Pin ${item.label}`} onClick={onFavorite}>
                  <Star className="h-3.5 w-3.5" />
                </RowAction>
              )}
              {onHide && (
                <RowAction label={`Hide ${item.label}`} onClick={onHide}>
                  <EyeOff className="h-3.5 w-3.5" />
                </RowAction>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function RowAction({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-6 w-6"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      }}
    >
      {children}
    </Button>
  )
}
