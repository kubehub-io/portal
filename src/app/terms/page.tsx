import type { Metadata } from "next"
import { LegalShell } from "@/components/legal/legal-shell"

export const metadata: Metadata = {
  title: "Terms of Service | KubeHub",
  description: "The terms that govern your use of KubeHub.",
}

export default function TermsPage() {
  return (
    <LegalShell
      title="Terms of Service"
      updated="December 7, 2026"
      intro="These Terms of Service (the “Terms”) govern your access to and use of KubeHub, including the hosted control plane, dashboard, CLI, documentation, and related services (together, the “Service”). By creating an account or using the Service, you agree to these Terms."
    >
      <section>
        <h2 className="text-xl font-semibold">1. Who we are</h2>
        <p className="mt-2">
          “KubeHub”, “we”, “us”, and “our” refer to the operator of the Service. “You” and “your” refer to the
          individual or organization that uses the Service. If you use the Service on behalf of an
          organization, you represent that you have authority to bind that organization to these Terms.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">2. The Service</h2>
        <p className="mt-2">
          KubeHub provides a hosted control plane and web dashboard for managing Kubernetes clusters that run
          on hardware you provide. The control plane, API server, and Kubernetes control-plane data are hosted
          by us. Your workloads, application data, and persistent volumes run on your own nodes and remain
          under your control.
        </p>
        <p className="mt-2">
          The Service is under active development. Features may change, be deprecated, or be added over time.
          We will make reasonable efforts to communicate material changes that affect how you use the Service.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">3. Accounts and eligibility</h2>
        <p className="mt-2">
          You must provide accurate account information, keep your credentials secure, and promptly notify us
          of any unauthorized use. You are responsible for all activity that occurs under your account,
          including actions taken by users you invite. You must be at least 16 years old, or the age of
          majority in your jurisdiction, to use the Service.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">4. Free plan and paid plans</h2>
        <p className="mt-2">
          The free plan is offered at no charge, does not require a credit card, and includes the limits
          described on our website or in the dashboard, such as the number of clusters, nodes, and public app
          exposures. We may change free-plan limits with reasonable notice.
        </p>
        <p className="mt-2">
          Paid plans may be introduced in the future. If you purchase a paid plan, the pricing, billing terms,
          renewal, cancellation, and refund terms presented at checkout will apply in addition to these Terms.
          Unless stated otherwise, fees are exclusive of taxes, and you are responsible for applicable taxes.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">5. Acceptable use</h2>
        <p className="mt-2">You agree not to use the Service to:</p>
        <ul className="mt-3 list-disc space-y-1 pl-6">
          <li>Violate any law, regulation, or third-party right, including intellectual-property and privacy rights.</li>
          <li>Distribute malware, conduct attacks, send spam, or otherwise abuse networks or systems.</li>
          <li>Attempt to gain unauthorized access to the Service, other accounts, or our infrastructure.</li>
          <li>Interfere with or disrupt the integrity, security, or performance of the Service.</li>
          <li>Resell or provide the Service to third parties as a standalone offering without our written permission.</li>
          <li>Use the Service to store or transmit content that is illegal, harmful, or that you do not have the right to use.</li>
        </ul>
        <p className="mt-3">
          We may suspend or limit access to protect the Service, our users, or third parties, or to comply
          with law. Where practical, we will tell you why.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">6. Your content and data</h2>
        <p className="mt-2">
          You retain all rights to the applications, configurations, container images, and other content you
          deploy or store through the Service (“Your Content”). You grant us the limited rights necessary to
          host, process, transmit, and display Your Content solely to provide and improve the Service, to
          comply with law, and to enforce these Terms.
        </p>
        <p className="mt-2">
          The hosted control plane stores Kubernetes control-plane data, including Kubernetes Secrets, because
          it is required to operate your cluster. Your workloads, application data, and persistent volumes
          remain on your nodes. Our{" "}
          <a href="/privacy" className="text-primary hover:underline">
            Privacy Policy
          </a>{" "}
          describes how we handle personal information.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">7. Your responsibilities</h2>
        <p className="mt-2">You are responsible for:</p>
        <ul className="mt-3 list-disc space-y-1 pl-6">
          <li>The security, configuration, and maintenance of your nodes, clusters, applications, and data.</li>
          <li>Backing up Your Content and any data you cannot afford to lose. The Service is not a backup service.</li>
          <li>Managing access for your users and keeping credentials, kubeconfigs, and secrets confidential.</li>
          <li>Ensuring your use of the Service complies with the laws and regulations that apply to you.</li>
          <li>Obtaining all rights and consents needed for content you deploy or process through the Service.</li>
        </ul>
      </section>

      <section>
        <h2 className="text-xl font-semibold">8. Intellectual property</h2>
        <p className="mt-2">
          The Service, including its software, design, documentation, and trademarks, is owned by us or our
          licensors and is protected by intellectual-property laws. These Terms do not grant you any rights to
          our trademarks, logos, or brand features except as permitted in writing. Open-source components are
          governed by their respective licenses.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">9. Third-party services</h2>
        <p className="mt-2">
          The Service may integrate with or link to third-party services, such as identity providers, DNS
          providers, container registries, and open-source projects. We do not control those services and are
          not responsible for their availability, security, or terms. Your use of a third-party service is
          between you and that provider.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">10. Availability, changes, and support</h2>
        <p className="mt-2">
          We work to keep the Service available and reliable, but we do not guarantee uninterrupted or
          error-free operation. The Service may be unavailable during maintenance, outages, or events beyond
          our reasonable control. The free plan is provided on a best-effort basis and does not include a
          service-level agreement.
        </p>
        <p className="mt-2">
          Support is available as described on our{" "}
          <a href="/support" className="text-primary hover:underline">
            Support page
          </a>
          . We may modify, suspend, or discontinue all or part of the Service. If we discontinue the Service
          materially, we will provide reasonable advance notice and an opportunity to export data where
          feasible.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">11. Disclaimers</h2>
        <p className="mt-2">
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, THE SERVICE IS PROVIDED “AS IS” AND “AS AVAILABLE”, WITHOUT
          WARRANTIES OF ANY KIND, WHETHER EXPRESS, IMPLIED, OR STATUTORY, INCLUDING WARRANTIES OF
          MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, TITLE, NON-INFRINGEMENT, AND QUIET ENJOYMENT. WE
          DO NOT WARRANT THAT THE SERVICE WILL BE SECURE, UNINTERRUPTED, OR FREE OF ERRORS, OR THAT DATA WILL
          NOT BE LOST OR CORRUPTED. YOU ARE SOLELY RESPONSIBLE FOR MAINTAINING BACKUPS.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">12. Limitation of liability</h2>
        <p className="mt-2">
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, WE WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL,
          CONSEQUENTIAL, OR PUNITIVE DAMAGES, OR FOR ANY LOSS OF PROFITS, REVENUE, DATA, GOODWILL, OR BUSINESS
          OPPORTUNITY, ARISING OUT OF OR RELATING TO THESE TERMS OR THE SERVICE, EVEN IF WE HAVE BEEN ADVISED
          OF THE POSSIBILITY OF SUCH DAMAGES.
        </p>
        <p className="mt-2">
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, OUR TOTAL LIABILITY FOR ALL CLAIMS ARISING OUT OF OR
          RELATING TO THESE TERMS OR THE SERVICE WILL NOT EXCEED THE GREATER OF (A) THE AMOUNT YOU PAID US FOR
          THE SERVICE IN THE TWELVE MONTHS BEFORE THE EVENT GIVING RISE TO THE CLAIM, OR (B) USD 100. SOME
          JURISDICTIONS DO NOT ALLOW CERTAIN LIMITATIONS, SO PARTS OF THIS SECTION MAY NOT APPLY TO YOU.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">13. Indemnification</h2>
        <p className="mt-2">
          To the extent permitted by law, you will indemnify and hold us harmless from claims, damages,
          liabilities, and expenses (including reasonable legal fees) arising from Your Content, your use of
          the Service, your violation of these Terms, or your violation of any law or third-party right.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">14. Termination</h2>
        <p className="mt-2">
          You may stop using the Service and delete your account at any time. We may suspend or terminate your
          access if you materially breach these Terms, if required by law, or if your use creates a security
          or operational risk. On termination, your right to use the Service ends. Provisions that by their
          nature should survive termination, including sections on intellectual property, disclaimers,
          liability, and indemnification, will survive.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">15. Changes to these Terms</h2>
        <p className="mt-2">
          We may update these Terms from time to time. If a change is material, we will provide reasonable
          notice, such as by email or in the dashboard, before it takes effect. By continuing to use the
          Service after the updated Terms take effect, you agree to the updated Terms. The “Last updated” date
          above shows when these Terms were last revised.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">16. Governing law and disputes</h2>
        <p className="mt-2">
          These Terms are governed by the laws applicable to the operator of the Service, without regard to
          conflict-of-law principles. Before bringing a formal claim, you agree to contact us and attempt to
          resolve the dispute informally in good faith. Nothing in this section limits any rights you may have
          under mandatory consumer-protection laws in your place of residence.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-semibold">17. Contact</h2>
        <p className="mt-2">
          Questions about these Terms? Email{" "}
          <a href="mailto:admin@kubehub.io" className="text-primary hover:underline">
            admin@kubehub.io
          </a>
          . For help using the Service, see the{" "}
          <a href="/support" className="text-primary hover:underline">
            Support page
          </a>
          .
        </p>
      </section>
    </LegalShell>
  )
}
