import Link from "next/link"
import type { ReactNode } from "react"

type LegalShellProps = {
  title: string
  updated?: string
  intro?: ReactNode
  children: ReactNode
}

export function LegalShell({ title, updated, intro, children }: LegalShellProps) {
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-6 py-16 text-foreground">
      <Link href="/" className="text-sm text-primary hover:underline">
        ← KubeHub home
      </Link>
      <h1 className="mt-6 text-4xl font-bold tracking-tight">{title}</h1>
      {updated ? <p className="mt-3 text-muted-foreground">Last updated {updated}</p> : null}
      {intro ? <p className="mt-4 leading-7 text-muted-foreground">{intro}</p> : null}

      <div className="mt-10 space-y-8 leading-7">{children}</div>

      <nav
        aria-label="Legal and support"
        className="mt-16 flex flex-wrap gap-x-6 gap-y-2 border-t pt-6 text-sm text-muted-foreground"
      >
        <Link href="/support" className="hover:text-foreground">
          Support
        </Link>
        <Link href="/terms" className="hover:text-foreground">
          Terms of Service
        </Link>
        <Link href="/privacy" className="hover:text-foreground">
          Privacy
        </Link>
        <a href="mailto:admin@kubehub.io" className="hover:text-foreground">
          admin@kubehub.io
        </a>
      </nav>
    </main>
  )
}
