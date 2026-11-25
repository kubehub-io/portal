import { cn } from "@/lib/utils"

/**
 * KubeHub brand mark: two boat-like hulls with straight crossed oars.
 * The blue elements use `currentColor` so the mark adapts to the theme.
 */
export function LogoMark({
  className,
  title,
}: {
  className?: string
  title?: string
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      className={cn("h-7 w-7 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <g transform="translate(0 12)">
        <g fill="currentColor">
          {/* left boat: pointed bow, broad midsection, flat transom */}
          <g transform="rotate(8 128 128)">
            <path d="M64 18 C94 60 96 100 94 140 C94 176 92 206 88 210 H40 C36 206 34 176 34 140 C32 100 34 60 64 18 Z" />
            <g fill="#ffffff">
              <rect x="49" y="136" width="30" height="18" rx="4" />
              <rect x="49" y="161" width="30" height="18" rx="4" />
              <rect x="49" y="186" width="30" height="18" rx="4" />
            </g>
          </g>
          {/* right boat, mirrored splay */}
          <g transform="rotate(-8 128 128)">
            <path d="M192 18 C222 60 224 100 222 140 C222 176 220 206 216 210 H168 C164 206 162 176 162 140 C160 100 162 60 192 18 Z" />
            <g fill="#ffffff">
              <rect x="175" y="136" width="30" height="18" rx="4" />
              <rect x="175" y="161" width="30" height="18" rx="4" />
              <rect x="175" y="186" width="30" height="18" rx="4" />
            </g>
          </g>
        </g>
        {/* straight crossed oars: handle -> shaft -> paddle, all on one line */}
        <g
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M108 84 L140 156" strokeWidth="10" />
          <path d="M140 156 L152 180" strokeWidth="22" />
          <path d="M148 84 L116 156" strokeWidth="10" />
          <path d="M116 156 L104 180" strokeWidth="22" />
        </g>
        {/* T-shaped oar handles */}
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="9"
          strokeLinecap="round"
        >
          <path d="M99 89 L117 80" />
          <path d="M157 89 L139 80" />
        </g>
      </g>
    </svg>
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
