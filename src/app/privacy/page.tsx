import type { Metadata } from "next"
import { LegalShell } from "@/components/legal/legal-shell"

export const metadata: Metadata = {
  title: "Privacy | KubeHub",
  description: "How KubeHub handles your data and privacy.",
}

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy at KubeHub" updated="November 15, 2026">
      <section>
        <h2 className="text-xl font-semibold">What we store</h2>
        <p className="mt-2">
          We store your sign-in identity and the account, cluster, and billing information needed to provide KubeHub. The hosted control plane also stores Kubernetes control-plane data, including Kubernetes Secrets, because it is required to operate your cluster.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">What stays on your hardware</h2>
        <p className="mt-2">
          Your workloads, application data, and persistent volumes run on your nodes and remain there. KubeHub does not copy application files or volume contents into its hosted service. If you need secret values to remain on your hardware too, use a self-hosted secret manager such as Vault.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Access and telemetry</h2>
        <p className="mt-2">
          We process requests, audit information, and basic service telemetry to authenticate users, secure the platform, troubleshoot failures, and keep the service reliable. We do not sell personal information or use your application data for advertising.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Questions</h2>
        <p className="mt-2">
          For privacy questions or deletion requests, contact <a className="text-primary hover:underline" href="mailto:admin@kubehub.io">admin@kubehub.io</a>.
        </p>
      </section>
    </LegalShell>
  )
}
