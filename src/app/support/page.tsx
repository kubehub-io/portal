import type { Metadata } from "next"
import { BookOpen, GitBranch, Mail } from "lucide-react"
import { LegalShell } from "@/components/legal/legal-shell"

export const metadata: Metadata = {
  title: "Support | KubeHub",
  description: "Get help with KubeHub clusters, nodes, apps, and accounts.",
}

const channels = [
  {
    icon: BookOpen,
    title: "Documentation",
    description: "Step-by-step guides for the CLI, connecting nodes, exposing apps, and custom domains.",
    href: "https://docs.kubehub.io",
    label: "docs.kubehub.io",
  },
  {
    icon: GitBranch,
    title: "Support",
    description: "Report a bug, request a feature, or browse examples and release notes.",
    href: "https://github.com/orgs/kubehub-io/discussions",
    label: "https://github.com/orgs/kubehub-io/discussions",
  },
  {
    icon: Mail,
    title: "Email",
    description: "Account, billing, security, and privacy questions. We reply as soon as we can.",
    href: "mailto:admin@kubehub.io",
    label: "admin@kubehub.io",
  },
]

export default function SupportPage() {
  return (
    <LegalShell
      title="KubeHub Support"
      intro="KubeHub is built to be simple, but clusters and networking can still surprise you. Start with the docs, then reach out if you are stuck."
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {channels.map(({ icon: Icon, title, description, href, label }) => (
          <a
            key={title}
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel={href.startsWith("http") ? "noreferrer" : undefined}
            className="group rounded-lg border bg-card p-5 transition-colors hover:border-primary/50 hover:bg-accent/40"
          >
            <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold">{title}</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p>
            <span className="mt-3 inline-block text-sm text-primary group-hover:underline">{label} →</span>
          </a>
        ))}
      </div>

      <section>
        <h2 className="text-xl font-semibold">Frequently asked questions</h2>

        <div className="mt-4 divide-y rounded-lg border">
          <details className="group px-5 py-4" open>
            <summary className="cursor-pointer list-none font-medium marker:content-none">
              <span className="flex items-center justify-between gap-4">
                How do I create my first cluster?
                <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Sign in, choose <strong className="font-medium text-foreground">Clusters</strong>, and create a
              cluster. Then install the KubeHub CLI on the machine that will become a node and run the join
              command shown in the dashboard. The node registers itself and appears under{" "}
              <strong className="font-medium text-foreground">Nodes</strong> within a few minutes.
            </p>
          </details>

          <details className="group px-5 py-4">
            <summary className="cursor-pointer list-none font-medium marker:content-none">
              <span className="flex items-center justify-between gap-4">
                What do I need to run a node?
                <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              A Linux machine (x86_64 or arm64) with systemd, root or sudo access, and outbound internet
              connectivity. The machine can be a VPS, a home server, or a spare computer. Application data and
              persistent volumes stay on that machine.
            </p>
          </details>

          <details className="group px-5 py-4">
            <summary className="cursor-pointer list-none font-medium marker:content-none">
              <span className="flex items-center justify-between gap-4">
                My node is not connecting. What should I check?
                <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Confirm the CLI is installed and the join command was run with root privileges. Check that the
              machine can reach the internet, that its clock is correct, and review the CLI or service logs.
              When contacting support, include your cluster name, the node hostname, the command you ran, and
              the error output.
            </p>
          </details>

          <details className="group px-5 py-4">
            <summary className="cursor-pointer list-none font-medium marker:content-none">
              <span className="flex items-center justify-between gap-4">
                Can I use my own domain?
                <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Yes. Follow the{" "}
              <a
                href="https://docs.kubehub.io/bring_your_own_domain/"
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                Bring Your Own Domain guide
              </a>{" "}
              to point a DNS record at a KubeHub app and attach a certificate.
            </p>
          </details>

          <details className="group px-5 py-4">
            <summary className="cursor-pointer list-none font-medium marker:content-none">
              <span className="flex items-center justify-between gap-4">
                Is the free plan really free?
                <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Yes, and no credit card is required. The free plan includes one cluster, up to three nodes,
              unlimited internal app exposure, and five public app exposures. Capacity is limited while we
              build out paid plans with reserved capacity and priority support.
            </p>
          </details>

          <details className="group px-5 py-4">
            <summary className="cursor-pointer list-none font-medium marker:content-none">
              <span className="flex items-center justify-between gap-4">
                Where is my data stored?
                <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Your workloads, application data, and persistent volumes stay on your nodes. The hosted control
              plane stores the Kubernetes control-plane data needed to operate the cluster, including
              Kubernetes Secrets. See the{" "}
              <a href="/privacy" className="text-primary hover:underline">
                Privacy Policy
              </a>{" "}
              for details.
            </p>
          </details>

          <details className="group px-5 py-4">
            <summary className="cursor-pointer list-none font-medium marker:content-none">
              <span className="flex items-center justify-between gap-4">
                How do I delete my cluster or account?
                <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
              </span>
            </summary>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              You can delete a cluster from the dashboard. To delete your account and associated data, email{" "}
              <a href="mailto:admin@kubehub.io" className="text-primary hover:underline">
                admin@kubehub.io
              </a>{" "}
              from the address on the account. Note that workloads on your own machines are not removed
              automatically when a cluster is deleted.
            </p>
          </details>
        </div>
      </section>

      <section>
        <h2 className="text-xl font-semibold">Before you contact us</h2>
        <p className="mt-2">
          Including the right details up front helps us reproduce and fix the problem faster. Where relevant,
          send us:
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-6">
          <li>The email address on your KubeHub account.</li>
          <li>Your cluster name or ID, and any affected node hostnames.</li>
          <li>What you expected to happen and what actually happened.</li>
          <li>The exact commands you ran and their error output (redact tokens and secret values).</li>
          <li>Timestamps with your timezone, plus screenshots if the issue is in the UI.</li>
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">
          Never send passwords, kubeconfigs, private keys, or secret values. We will never ask for them.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">Response times</h2>
        <p className="mt-2">
          Community support is provided on a best-effort basis by email and GitHub, usually within a few
          business days. Priority support is planned as part of the Pro plan. For security issues, please
          email{" "}
          <a href="mailto:admin@kubehub.io" className="text-primary hover:underline">
            admin@kubehub.io
          </a>{" "}
          with “security” in the subject line rather than opening a public issue.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">Not sure where to start?</h2>
        <p className="mt-2">
          Check the{" "}
          <a href="https://docs.kubehub.io" target="_blank" rel="noreferrer" className="text-primary hover:underline">
            documentation
          </a>{" "}
          and the{" "}
          <a href="https://github.com/kubehub-io" target="_blank" rel="noreferrer" className="text-primary hover:underline">
            KubeHub GitHub organization
          </a>
          . If you still need a hand, email{" "}
          <a href="mailto:admin@kubehub.io" className="text-primary hover:underline">
            admin@kubehub.io
          </a>
          . We read every message.
        </p>
      </section>
    </LegalShell>
  )
}
