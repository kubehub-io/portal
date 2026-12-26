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
  ChevronDown,
  ChevronRight,
  Loader2,
  PanelLeft,
  Settings2,
  Star,
  EyeOff,
  X,
} from "lucide-react"
import type { GroupIconId } from "@/lib/group-icon"
import { GroupIcon } from "@/components/layout/group-icon"
import {
  CUSTOM_RESOURCES_NAV_ITEM,
  NAV_GROUPS,
  STANDALONE_NAV_ITEMS,
  availableResourceTypeNavIds,
  getGroupResourceItems,
  getNavItem,
  groupIconIdForFavorite,
  isNavItemActive,
  resourceTypeFavoriteAvailability,
} from "@/lib/navigation"
import {
  navItemToFavorite,
  resourceTypeToFavorite,
  useResourceNavStore,
  type FavoriteResource,
} from "@/stores/resource-nav-store"
import { resourceTypeKey } from "@/lib/resource-types"
import { NavCustomizeDialog } from "@/components/layout/nav-customize-dialog"
import { Brand, LogoMark } from "@/components/brand/logo"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"

interface DisplayItem {
  id: string
  label: string
  href: string
  /** Group icon shown on the row. Only favorites and Custom Resources carry one. */
  groupIcon?: GroupIconId
  /** Shown greyed out because the cluster cannot serve the tab right now. */
  unreachable: boolean
  reason?: string
  tooltip?: string
  customResource?: boolean
  /** API coordinates of a discovered resource type, so the row can be pinned. */
  group?: string
  version?: string
  kind?: string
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
  const collapsedGroups = useResourceNavStore((s) => s.collapsedGroups)
  const hydrate = useResourceNavStore((s) => s.hydrate)
  const toggleFavorite = useResourceNavStore((s) => s.toggleFavorite)
  const toggleHidden = useResourceNavStore((s) => s.toggleHidden)
  const toggleCollapsedGroup = useResourceNavStore((s) => s.toggleCollapsedGroup)
  const removeFavorite = useResourceNavStore((s) => s.removeFavorite)

  useEffect(() => {
    hydrate()
  }, [hydrate])

  const availability = useNavAvailability()
  const { data: discovery } = useAPIDiscovery()
  const enabledControllersKey = (activeCluster?.spec.managedControllerProfile?.enabledControllers ?? []).join(",")
  const groupResourceItems = useMemo(
    () => getGroupResourceItems(discovery, enabledControllersKey ? enabledControllersKey.split(",") : []),
    [discovery, enabledControllersKey],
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
      groupIcon: groupIconIdForFavorite(fav),
      unreachable: availability.unreachable,
      reason: availability.reason,
      tooltip,
    }
  })

  const pinnedIds = new Set(favorites.map((f) => f.id))

  // Tabs rendered beside the group headers instead of inside a group.
  const standaloneItems: DisplayItem[] = STANDALONE_NAV_ITEMS.flatMap((item) => {
    if (pinnedIds.has(item.id) || hidden.includes(item.id)) return []
    const status = availability.get(item.id)
    if (status?.available === false) return []
    return [{
      id: item.id,
      label: item.label,
      href: item.href,
      groupIcon: item.groupIcon,
      unreachable: status?.unreachable ?? false,
      reason: status?.reason,
    }]
  })

  const customResourcesItem: DisplayItem | null = pinnedIds.has(CUSTOM_RESOURCES_NAV_ITEM.id)
    ? null
    : {
        id: CUSTOM_RESOURCES_NAV_ITEM.id,
        label: CUSTOM_RESOURCES_NAV_ITEM.label,
        href: CUSTOM_RESOURCES_NAV_ITEM.href,
        groupIcon: "other",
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
        unreachable: status?.unreachable ?? false,
        reason: status?.reason,
      })
    }
    for (const entry of groupResourceItems) {
      if (entry.groupId !== group.id) continue
      items.push({
        id: entry.item.id,
        label: entry.item.label,
        href: entry.item.href,
        unreachable: isClusterStopped,
        reason: isClusterStopped ? "Cluster is stopped" : undefined,
        customResource: true,
        group: entry.item.k8sGroup,
        version: entry.item.k8sVersion,
        kind: entry.item.k8sKind,
      })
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
          groupCollapsed={collapsedGroups.includes(controlPlaneGroup.id)}
          onToggleGroup={() => toggleCollapsedGroup(controlPlaneGroup.id)}
          isActive={isActive}
          onNavigate={onNavigate}
          pinnedIds={pinnedIds}
          toggleFavorite={toggleFavorite}
          toggleHidden={toggleHidden}
        />
      )}

      {standaloneItems.length > 0 && (
        <div className="mb-2">
          {standaloneItems.map((item) => (
            <NavRow
              key={item.id}
              item={item}
              collapsed={collapsed}
              active={isActive(item)}
              onNavigate={onNavigate}
              onFavorite={() => {
                const target = navItemToFavorite(item.id)
                if (target) toggleFavorite(target)
              }}
              onHide={() => toggleHidden(item.id)}
            />
          ))}
        </div>
      )}

      {favoriteItems.length > 0 && (
        collapsed ? (
          <RailGroupButton
            iconId="favorites"
            label="Favorites"
            items={favoriteItems}
            isActive={isActive}
            onNavigate={onNavigate}
          />
        ) : (
          <div className="mb-2">
            <GroupHeader
              id="favorites"
              label="Favorites"
              collapsedGroup={collapsedGroups.includes("favorites")}
              onToggle={() => toggleCollapsedGroup("favorites")}
            />
            {!collapsedGroups.includes("favorites") && favoriteItems.map((item) => (
              <NavRow
                key={item.id}
                item={item}
                collapsed={false}
                indented
                active={isActive(item)}
                onNavigate={onNavigate}
                onUnpin={() => removeFavorite(item.id)}
                tooltip={item.tooltip}
              />
            ))}
          </div>
        )
      )}

      {otherGroups.map((group) => (
        <NavGroup
          key={group.id}
          group={group}
          collapsed={collapsed}
          groupCollapsed={collapsedGroups.includes(group.id)}
          onToggleGroup={() => toggleCollapsedGroup(group.id)}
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
  /** Indent one level deeper so the row's icon sits under the group header label, not beside the group icon. */
  indented?: boolean
  active: boolean
  onNavigate?: () => void
  onFavorite?: () => void
  onHide?: () => void
  onUnpin?: () => void
  tooltip?: string
}

function GroupHeader({
  id,
  label,
  collapsedGroup,
  onToggle,
}: {
  id: string
  label: string
  collapsedGroup: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsedGroup}
      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-accent/60"
    >
      <GroupIcon id={id} />
      <span className="flex-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {collapsedGroup ? (
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : (
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
    </button>
  )
}

/**
 * Collapsed-rail stand-in for a group: its icon, linking to the first
 * reachable item in the group.
 */
function RailGroupButton({
  iconId,
  label,
  items,
  isActive,
  onNavigate,
}: {
  iconId: string
  label: string
  items: DisplayItem[]
  isActive: (item: DisplayItem) => boolean
  onNavigate?: () => void
}) {
  const target = items.find((item) => !item.unreachable) ?? items[0]
  if (!target) return null
  const anyActive = items.some((item) => isActive(item) && !item.unreachable)

  return (
    <div className="mb-2 flex justify-center">
      {target.unreachable ? (
        <span
          className="flex h-9 w-9 items-center justify-center opacity-50"
          title={label}
          aria-label={label}
        >
          <GroupIcon id={iconId} />
        </span>
      ) : (
        <Button
          variant={anyActive ? "secondary" : "ghost"}
          size="icon"
          asChild
          className={cn("h-9 w-9", anyActive && "bg-accent")}
          title={label}
          onClick={onNavigate}
        >
          <Link href={target.href} aria-label={label}>
            <GroupIcon id={iconId} />
          </Link>
        </Button>
      )}
    </div>
  )
}

function NavGroup({
  group,
  collapsed,
  groupCollapsed,
  onToggleGroup,
  isActive,
  onNavigate,
  pinnedIds,
  toggleFavorite,
  toggleHidden,
}: {
  group: { id: string; label: string; items: DisplayItem[] }
  collapsed: boolean
  groupCollapsed: boolean
  onToggleGroup: () => void
  isActive: (item: DisplayItem) => boolean
  onNavigate?: () => void
  pinnedIds: Set<string>
  toggleFavorite: (favorite: Omit<FavoriteResource, "addedAt">) => void
  toggleHidden: (id: string) => void
}) {
  const items = group.items.filter((item) => !pinnedIds.has(item.id))
  if (items.length === 0) return null

  if (collapsed) {
    return (
      <RailGroupButton
        iconId={group.id}
        label={group.label}
        items={items}
        isActive={isActive}
        onNavigate={onNavigate}
      />
    )
  }

  return (
    <div className="mb-2">
      <GroupHeader
        id={group.id}
        label={group.label}
        collapsedGroup={groupCollapsed}
        onToggle={onToggleGroup}
      />
      {!groupCollapsed && items.map((item) => (
        <NavRow
          key={item.id}
          item={item}
          collapsed={false}
          active={isActive(item)}
          onNavigate={onNavigate}
          onFavorite={group.id === "control-plane" ? undefined : () => {
            // Discovered resource types (CRDs, RBAC, ...) pin by API identity;
            // curated tabs pin by their nav id.
            if (item.customResource) {
              if (item.group === undefined || !item.version || !item.kind) return
              toggleFavorite(resourceTypeToFavorite({
                key: resourceTypeKey(item.group, item.version, item.kind),
                label: item.label,
                href: item.href,
                group: item.group,
                version: item.version,
                kind: item.kind,
              }))
              return
            }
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
  indented,
  active,
  onNavigate,
  onFavorite,
  onHide,
  onUnpin,
  tooltip,
}: NavRowProps) {
  const isActive = active && !item.unreachable
  const row = (
    <Button
      variant={isActive ? "secondary" : "ghost"}
      size="sm"
      asChild
      className={cn(
        "w-full justify-start gap-2 px-2 text-sm font-normal",
        // Text-only rows indent to the group header label; favorite rows
        // indent one level more so their icon is a child of the group,
        // not a peer of the header icon.
        !collapsed && (indented || !item.groupIcon) && "pl-8",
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
        {item.groupIcon && <GroupIcon id={item.groupIcon} />}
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
