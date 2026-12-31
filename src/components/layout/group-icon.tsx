import Image from "next/image"
import {
  Activity,
  Boxes,
  Container,
  FileJson,
  HardDrive,
  Layers,
  Network,
  Route,
  Server,
  Shield,
  Star,
  type LucideIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import type { GroupIconId, SystemIconId } from "@/lib/group-icon"
import fluxIcon from "@/assets/system-icons/flux.svg"
import cnpgIcon from "@/assets/system-icons/cnpg.svg"
import certManagerIcon from "@/assets/system-icons/cert-manager.svg"
import valkeyIcon from "@/assets/system-icons/valkey.svg"
import agentSandboxIcon from "@/assets/system-icons/agent-sandbox.svg"

const LUCIDE_GROUP_ICONS: Record<string, LucideIcon> = {
  "control-plane": Server,
  cluster: Layers,
  namespaces: Layers,
  events: Activity,
  workloads: Container,
  network: Network,
  gateway: Route,
  security: Shield,
  storage: HardDrive,
  config: FileJson,
  favorites: Star,
  other: Boxes,
}

const SYSTEM_GROUP_ICONS: Record<string, typeof fluxIcon> = {
  fluxcd: fluxIcon,
  cnpg: cnpgIcon,
  "cert-manager": certManagerIcon,
  valkey: valkeyIcon,
  "agent-sandbox": agentSandboxIcon,
  sandbox: agentSandboxIcon,
  postgres: cnpgIcon,
}

const SYSTEM_ALT: Record<string, string> = {
  fluxcd: "Flux",
  cnpg: "CloudNativePG",
  "cert-manager": "cert-manager",
  valkey: "Valkey",
  "agent-sandbox": "Agent Sandbox",
  sandbox: "Agent Sandbox",
  postgres: "CloudNativePG",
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
