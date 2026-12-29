export interface AppConfig {
  apiUrl: string
  oidcConfig?: {
    issuer: string
    clientId: string
    redirectUri?: string
  }
  webShellConfig?: {
    image: string
    sandboxImage?: string
    specVersion: string
  }
  monitoringConfig?: {
    perses?: string
    /**
     * Base URL of the monitoring API (origin only, e.g.
     * https://alertmanager.<svcZone>). Empty keeps same-origin relative calls.
     */
    apiUrl?: string
  }
}

const DEFAULTS: AppConfig = {
  apiUrl: "",
  oidcConfig: {
    issuer: "",
    clientId: "",
  },
  webShellConfig: {
    image: "ghcr.io/kubehub-io/portal-webshell:main-20260731-7",
    specVersion: "1",
  },
  monitoringConfig: {
    apiUrl: "",
  },
}

let cachedConfig: AppConfig | null = null
let fetchPromise: Promise<AppConfig> | null = null

export async function getConfig(): Promise<AppConfig> {
  if (cachedConfig) return cachedConfig

  if (!fetchPromise) {
    fetchPromise = fetch("/config.json")
      .then((r) => {
        if (!r.ok) throw new Error(`Failed to load config.json (${r.status})`)
        return r.json() as Promise<AppConfig>
      })
      .then((cfg) => (cachedConfig = cfg))
      .catch(() => DEFAULTS)
  }

  return fetchPromise
}

export function getConfigSync(): AppConfig {
  return cachedConfig ?? DEFAULTS
}
