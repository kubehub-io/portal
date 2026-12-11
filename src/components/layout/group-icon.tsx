import Image from "next/image"
import {
  Boxes,
  Container,
  FileJson,
  HardDrive,
  Layers,
  Network,
  Server,
  Star,
  type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import type { GroupIconId, SystemIconId } from "@/lib/group-icon"
import fluxIcon from "@/assets/system-icons/flux.svg"
import cnpgIcon from "@/assets/system-icons/cnpg.svg"
import certManagerIcon from "@/assets/system-icons/cert-manager.svg"
import agentSandboxIcon from "@/assets/system-icons/agent-sandbox.svg"

const LUCIDE_GROUP_ICONS: Record<string, LucideIcon> = {
  "control-plane": Server,
  basic: Layers,
  workloads: Container,
  network: Network,
  storage: HardDrive,
  config: FileJson,
  favorites: Star,
  other: Boxes,
}

const SYSTEM_GROUP_ICONS: Record<SystemIconId, typeof fluxIcon> = {
  fluxcd: fluxIcon,
  cnpg: cnpgIcon,
  "cert-manager": certManagerIcon,
  "agent-sandbox": agentSandboxIcon,
}

const SYSTEM_ALT: Record<SystemIconId, string> = {
  fluxcd: "Flux",
  cnpg: "CloudNativePG",
  "cert-manager": "cert-manager",
  "agent-sandbox": "Agent Sandbox",
}

/**
 * The icon for a sidebar group or system API group. Renders nothing for
 * an unknown id. Decorative next to a text label, except system marks
 * which carry their own alt text.
 */
export function GroupIcon({
  id,
  className,
}: {
  id: GroupIconId | string | undefined
  className?: string
}) {
  if (!id) return null

  const systemIcon = SYSTEM_GROUP_ICONS[id as SystemIconId]
  if (systemIcon) {
    return (
      <Image
        src={systemIcon}
        alt={SYSTEM_ALT[id as SystemIconId]}
        width={32}
        height={32}
        className={cn("h-4 w-4 shrink-0 object-contain", className)}
      />
    )
  }

  const Icon = LUCIDE_GROUP_ICONS[id]
  if (!Icon) return null
  return <Icon className={cn("h-4 w-4 shrink-0 text-muted-foreground", className)} aria-hidden="true" />
}
