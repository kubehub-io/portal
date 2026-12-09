import type { Metadata } from "next"
import { Geist, Geist_Mono } from "next/font/google"
import "./globals.css"
import "@xterm/xterm/css/xterm.css"
import { Providers } from "@/components/providers"
import twitterCardImage from "@/assets/twitter-card.png"

const SITE_URL = "https://kubehub.io"
const SITE_TITLE = "KubeHub"
const SITE_DESCRIPTION =
  "Managed Kubernetes experience, onboard node from anywhere, local friendly."

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
})

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon.ico", type: "image/x-icon", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-icon.png", type: "image/png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: SITE_TITLE,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    images: [
      {
        url: twitterCardImage.src,
        width: twitterCardImage.width,
        height: twitterCardImage.height,
        alt: SITE_TITLE,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [twitterCardImage.src],
    // `site` / `creator` are optional @handles — omitted until a real
    // Twitter/X account is configured.
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full">
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var r=new XMLHttpRequest();r.open("GET","/scripts.html",true);r.onreadystatechange=function(){if(r.readyState===4&&r.status===200){var d=document.createElement("div");d.innerHTML=r.responseText;var ls=d.getElementsByTagName("script");for(var i=0;i<ls.length;i++){var s=document.createElement("script");if(ls[i].src){s.src=ls[i].src;s.async=ls[i].async;}else{s.text=ls[i].text;}(document.head||document.documentElement).appendChild(s);}}};r.send();})()`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("theme");var r=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme:dark)").matches);document.documentElement.classList.toggle("dark",r)}catch(e){}})()`,
          }}
        />
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
