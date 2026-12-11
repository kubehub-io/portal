import type { Metadata } from "next"
import { LegalShell } from "@/components/legal/legal-shell"

export const metadata: Metadata = {
  title: "Privacy | KubeHub",
  description: "How KubeHub handles your data and privacy.",
}

export default function PrivacyPage() {
  return (
    <LegalShell title="Privacy at KubeHub" updated="December 10, 2026">
      <section>
        <h2 className="text-xl font-semibold">Personal data we collect</h2>
        <p className="mt-2">
          We collect very little personal data. The only personal data we store is the email address associated with your account, which we obtain when you sign in with a social login provider and keep in our own Keycloak database. We use it only to authenticate you and operate your account.
        </p>
        <p className="mt-2">
          Everything else we store is Kubernetes cluster and settings data needed to provide the service: cluster and node configuration, account settings, and hosted control-plane data, including Kubernetes Secrets, because storing them is required to operate your cluster. We do not collect other categories of personal data.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Sharing and recipients</h2>
        <p className="mt-2">
          We do not share your personal data with anyone. Your email address is kept in our own systems and is not sold, disclosed, or shared with third parties. We do not use personal data for advertising, tracking, or behavioral profiling.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Retention</h2>
        <p className="mt-2">
          Your email address is kept while your account exists, so you can sign in. Cluster and settings data is deleted after the cluster is deleted: once you delete a cluster, we remove its associated data within two weeks.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">What stays on your hardware</h2>
        <p className="mt-2">
          Your workloads, application data, and persistent volumes run on your nodes and remain there. KubeHub does not copy application files or volume contents into its hosted service. If you need secret values to remain on your hardware too, use a self-hosted secret manager such as Vault.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold">Your controls and questions</h2>
        <p className="mt-2">
          You control your cluster data: you can delete a cluster at any time from the dashboard, which starts the two-week deletion timeline above. For privacy questions, or to request deletion of your account data, contact <a className="text-primary hover:underline" href="mailto:admin@kubehub.io">admin@kubehub.io</a>.
        </p>
      </section>
    </LegalShell>
  )
}
