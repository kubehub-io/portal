import Image from "next/image"
import { cn } from "@/lib/utils"

/**
 * KubeHub brand mark: a cargo ship carrying hexagonal pods over a wave.
 * The artwork lives in public/kubehub-logo.svg so there is a single source.
 */
export function LogoMark({
  className,
  title,
}: {
  className?: string
  title?: string
}) {
  return (
    <Image
      src="/kubehub-logo.svg"
      alt={title ?? ""}
      width={1024}
      height={1024}
      className={cn("h-7 w-7 shrink-0 object-contain", className)}
      aria-hidden={title ? undefined : true}
    />
  )
}

export function Brand({
  className,
  markClassName,
  textClassName,
  children = "KubeHub",
}: {
  className?: string
  markClassName?: string
  textClassName?: string
  children?: React.ReactNode
}) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <LogoMark className={cn("text-primary", markClassName)} />
      <span className={cn("font-semibold tracking-tight", textClassName)}>
        {children}
      </span>
    </span>
  )
}
