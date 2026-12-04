"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  applyShellSettings,
  readShellSettings,
  shellConfigMapRef,
  type ShellIsolation,
  type ShellSettings,
} from "@/hooks/use-cluster-shell"
import { useAuthStore } from "@/stores/auth-store"
import { useClusterStore } from "@/stores/cluster-store"
import { Loader2, Settings } from "lucide-react"

function sameSettings(a: ShellSettings, b: ShellSettings): boolean {
  if (a.persistStorage !== b.persistStorage) return false
  if (a.isolation !== b.isolation) return false
  if (!a.persistStorage) return true
  return a.storageSize.trim() === b.storageSize.trim() &&
    (a.storageClass?.trim() ?? "") === (b.storageClass?.trim() ?? "")
}

/**
 * Per-user shell settings. The values are stored as config.json in the
 * `shell-config-<subject>` ConfigMap, which is what the shell reads on start.
 */
export function ShellSettingsFlyout({ onSaved }: { onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [persistStorage, setPersistStorage] = useState(false)
  const [storageSize, setStorageSize] = useState("1Gi")
  const [storageClass, setStorageClass] = useState<string | null>(null)
  const [isolation, setIsolation] = useState<ShellIsolation>("gvisor")
  const [saved, setSaved] = useState<ShellSettings | null>(null)
  const [storageClasses, setStorageClasses] = useState<
    Array<{ name: string; isDefault: boolean }>
  >([])
  const [storageClassesLoading, setStorageClassesLoading] = useState(false)
  const [storageClassesError, setStorageClassesError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    readShellSettings()
      .then((settings) => {
        if (cancelled) return
        setPersistStorage(settings.persistStorage)
        setStorageSize(settings.storageSize)
        setStorageClass(settings.storageClass ?? null)
        setIsolation(settings.isolation)
        setSaved(settings)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      setLoading(true)
      setError(null)
      if (persistStorage) {
        fetchStorageClasses()
      }
    }
  }

  const fetchStorageClasses = async () => {
    setStorageClassesLoading(true)
    setStorageClassesError(null)
    const cluster = useClusterStore.getState().activeCluster
    const token = useAuthStore.getState().accessToken
    if (!cluster || !token) {
      setStorageClassesError("No active cluster or not authenticated")
      setStorageClassesLoading(false)
      return
    }
    try {
      const response = await fetch(
        `https://${cluster.status.publicDns}:8443/apis/storage.k8s.io/v1/storageclasses`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Host: cluster.status.publicDns,
          },
        }
      )
      if (!response.ok) {
        const text = await response.text()
        throw new Error(`Failed to fetch storage classes: ${response.status} ${text}`)
      }
      const data = (await response.json()) as {
        items: Array<{ metadata: { name: string } }>
      }
      const items = data.items.map((item) => {
        const metadata = item.metadata as { annotations?: Record<string, string> }
        const ann = metadata.annotations
        return {
          name: item.metadata.name,
          isDefault: ann ? ann["storageclass.kubernetes.io/is-default-class"] === "true" : false,
        }
      })
      setStorageClasses(items)
    } catch (err) {
      setStorageClassesError(
        err instanceof Error ? err.message : String(err)
      )
    } finally {
      setStorageClassesLoading(false)
    }
  }

  const handleSave = async () => {
    const next: ShellSettings = {
      persistStorage,
      storageSize: storageSize.trim() || "1Gi",
      storageClass: storageClass ?? undefined,
      isolation,
    }

    if (saved && sameSettings(saved, next)) {
      setOpen(false)
      return
    }

    setSaving(true)
    setError(null)
    try {
      await applyShellSettings(next)
      onSaved()
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const configMapRef = shellConfigMapRef()

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0"
          title="Shell settings"
          aria-label="Shell settings"
        >
          <Settings className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        <div className="border-b px-3 py-2">
          <p className="text-sm font-semibold">Shell settings</p>
          <p className="truncate text-[11px] text-muted-foreground" title={configMapRef}>
            Stored in {configMapRef}
          </p>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading settings...
          </div>
        ) : (
          <div className="space-y-4 p-3">
            <div className="flex items-start gap-2">
              <Checkbox
                id="shell-persist-storage"
                className="mt-0.5"
                checked={persistStorage}
                onCheckedChange={(value) => setPersistStorage(value === true)}
              />
              <div className="space-y-0.5">
                <Label htmlFor="shell-persist-storage" className="text-sm">
                  Persist workspace
                </Label>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Keep <code>/workspace</code> across shell restarts using a PVC.
                </p>
              </div>
            </div>

            {persistStorage && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="shell-storage-size" className="text-xs">
                    Size
                  </Label>
                  <Input
                    id="shell-storage-size"
                    className="h-8 text-xs"
                    value={storageSize}
                    onChange={(event) => setStorageSize(event.target.value)}
                    placeholder="1Gi"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="shell-storage-class" className="text-xs">
                    Storage class
                  </Label>
                  {storageClassesLoading ? (
                    <p className="h-8 text-xs text-muted-foreground animate-pink">
                      Loading storage classes...
                    </p>
                  ) : storageClassesError ? (
                    <p className="h-8 text-xs text-destructive">
                      {storageClassesError}
                    </p>
                  ) : storageClasses.length === 0 ? (
                    <p className="h-8 text-xs text-muted-foreground">
                      No storage classes found
                    </p>
                  ) : (
                    <Select
                      value={storageClass ?? ""}
                      onValueChange={(value) => setStorageClass(value as string)}
                    >
                      <SelectTrigger id="shell-storage-class" className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">Select storage class</SelectItem>
                        {storageClasses.map((sc) => (
                          <SelectItem key={sc.name} value={sc.name}>
                            <span className="text-sm">
                              {sc.name}
                              {sc.isDefault && (
                                <span className="text-[10px] text-muted-foreground ml-1">
                                  (default)
                                </span>
                              )}
                            </span>
                          </SelectItem>
                        ))}
                        {storageClassesLoading || storageClassesError ? (
                          <SelectItem value="loading-error">
                            <p className="p-1 text-xs text-muted-foreground">
                              {storageClassesError ||
                              storageClassesLoading
                                ? "Error loading storage classes"
                                : ""}
                            </p>
                          </SelectItem>
                        ) : null}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>
            )}

            {persistStorage && (
              <p className="-mt-2 text-[10px] leading-snug text-muted-foreground">
                Size and class apply when the workspace volume is first created.
              </p>
            )}

            <div className="space-y-1">
              <Label htmlFor="shell-isolation" className="text-xs">
                Isolation
              </Label>
              <Select value={isolation} onValueChange={(value) => setIsolation(value as ShellIsolation)}>
                <SelectTrigger id="shell-isolation" className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gvisor">gVisor (recommended)</SelectItem>
                  <SelectItem value="usernamespace">User namespace</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {error && <p className="break-words text-xs text-destructive">{error}</p>}
            <p className="text-[11px] leading-snug text-muted-foreground">
              Saving restarts the shell immediately. The workspace volume is kept.
            </p>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t px-3 py-2">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button size="sm" onClick={handleSave} disabled={loading || saving}>
            {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            Save &amp; restart
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
