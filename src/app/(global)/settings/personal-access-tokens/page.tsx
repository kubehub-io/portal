"use client"

import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  useCreatePersonalAccessToken,
  usePersonalAccessTokens,
  useRevokePersonalAccessToken,
} from "@/hooks/use-personal-access-tokens"
import {
  PERSONAL_ACCESS_TOKEN_PERMISSIONS,
  type PersonalAccessTokenCreateResponse,
  type PersonalAccessTokenInfo,
  type PersonalAccessTokenPermission,
} from "@/lib/api/control-plane"
import { Check, Copy, Loader2, Plus } from "lucide-react"

export type PersonalAccessTokenExpiryOption = "1day" | "7days" | "1month" | "3months" | "never"

export const PAT_EXPIRY_OPTIONS: Array<{ value: PersonalAccessTokenExpiryOption; label: string }> = [
  { value: "1day", label: "1 day" },
  { value: "7days", label: "7 days" },
  { value: "1month", label: "1 month" },
  { value: "3months", label: "3 months" },
  { value: "never", label: "Until deleted" },
]

/** Expiration timestamp for a dropdown choice; undefined means no expiration. */
export function patExpiryDate(
  option: PersonalAccessTokenExpiryOption,
  now: Date = new Date(),
): string | undefined {
  if (option === "never") return undefined
  const date = new Date(now)
  switch (option) {
    case "1day":
      date.setDate(date.getDate() + 1)
      break
    case "7days":
      date.setDate(date.getDate() + 7)
      break
    case "1month":
      date.setMonth(date.getMonth() + 1)
      break
    case "3months":
      date.setMonth(date.getMonth() + 3)
      break
  }
  return date.toISOString()
}

function formatDate(value?: string | null): string {
  if (!value) return "Never"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function tokenStatus(token: PersonalAccessTokenInfo): { label: string; variant: "success" | "warning" | "secondary" } {
  if (token.revokedAt) return { label: "Revoked", variant: "secondary" }
  if (token.expiresAt && new Date(token.expiresAt).getTime() <= Date.now()) {
    return { label: "Expired", variant: "warning" }
  }
  return { label: "Active", variant: "success" }
}

export default function PersonalAccessTokensPage() {
  const query = usePersonalAccessTokens()
  const create = useCreatePersonalAccessToken()
  const revoke = useRevokePersonalAccessToken()

  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState("")
  const [permissions, setPermissions] = useState<PersonalAccessTokenPermission[]>([])
  const [expiryOption, setExpiryOption] = useState<PersonalAccessTokenExpiryOption>("never")
  const [formError, setFormError] = useState<string | null>(null)
  const [created, setCreated] = useState<PersonalAccessTokenCreateResponse | null>(null)
  const [copied, setCopied] = useState(false)
  const [tokenToRevoke, setTokenToRevoke] = useState<PersonalAccessTokenInfo | null>(null)

  const openCreate = () => {
    setName("")
    setPermissions([])
    setExpiryOption("never")
    setFormError(null)
    setCreated(null)
    setCopied(false)
    create.reset()
    setCreateOpen(true)
  }

  const closeCreate = () => {
    setCreateOpen(false)
    // The secret is only available in the create response; drop it on close.
    setCreated(null)
    setCopied(false)
  }

  const togglePermission = (permission: PersonalAccessTokenPermission, checked: boolean) => {
    setPermissions((prev) =>
      checked ? [...prev, permission] : prev.filter((p) => p !== permission),
    )
  }

  const allSelected = permissions.length === PERSONAL_ACCESS_TOKEN_PERMISSIONS.length
  const someSelected = permissions.length > 0 && !allSelected
  const toggleAllPermissions = (checked: boolean) => {
    setPermissions(checked ? [...PERSONAL_ACCESS_TOKEN_PERMISSIONS] : [])
  }

  const handleCreate = () => {
    const trimmed = name.trim()
    if (!trimmed) {
      setFormError("Give this token a name.")
      return
    }
    if (trimmed.length > 100) {
      setFormError("The name must be 100 characters or fewer.")
      return
    }
    const expiresIso = patExpiryDate(expiryOption)
    setFormError(null)
    create.mutate(
      {
        name: trimmed,
        // Omit permissions to grant all currently supported permissions.
        permissions: permissions.length > 0 ? permissions : undefined,
        expiresAt: expiresIso,
      },
      {
        onSuccess: (data) => {
          setCreated(data)
          setCopied(false)
        },
      },
    )
  }

  const handleCopy = async () => {
    if (!created) return
    try {
      await navigator.clipboard.writeText(created.token)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const handleRevoke = () => {
    if (!tokenToRevoke) return
    revoke.mutate(tokenToRevoke.id, {
      onSuccess: () => setTokenToRevoke(null),
    })
  }

  const tokens = query.data ?? []
  const createError =
    formError ?? (create.error instanceof Error ? create.error.message : null)
  const revokeError = revoke.error instanceof Error ? revoke.error.message : null

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Personal access tokens</h2>
          <p className="text-muted-foreground">
            Long-lived tokens for automation. A token secret is shown only once, when it is
            created.
          </p>
        </div>
        <Button size="sm" className="ml-auto" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          New token
        </Button>
      </div>

      {query.isError && (
        <div className="rounded-md border border-destructive/50 p-4 text-sm text-destructive">
          Failed to load personal access tokens: {query.error.message}
        </div>
      )}

      <div className="rounded-md border">
        {query.isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Permissions</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {tokens.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                    No personal access tokens yet
                  </TableCell>
                </TableRow>
              ) : (
                tokens.map((token) => {
                  const status = tokenStatus(token)
                  return (
                    <TableRow key={token.id}>
                      <TableCell className="font-medium">{token.name}</TableCell>
                      <TableCell>
                        {token.permissions && token.permissions.length > 0 ? (
                          <div className="flex max-w-md flex-wrap gap-1">
                            {token.permissions.map((permission) => (
                              <Badge key={permission} variant="secondary">
                                {permission}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">All permissions</span>
                        )}
                      </TableCell>
                      <TableCell>{formatDate(token.createdAt)}</TableCell>
                      <TableCell>{formatDate(token.expiresAt)}</TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {!token.revokedAt && (
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                              revoke.reset()
                              setTokenToRevoke(token)
                            }}
                          >
                            Revoke
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })
              )}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={createOpen} onOpenChange={(open) => (open ? setCreateOpen(true) : closeCreate())}>
        <DialogContent className="max-w-md">
          {created ? (
            <>
              <DialogHeader>
                <DialogTitle>Token created</DialogTitle>
                <DialogDescription>
                  Copy this token now. It will not be shown again.
                </DialogDescription>
              </DialogHeader>
              <Input readOnly value={created.token} aria-label="Personal access token" />
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={handleCopy}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy token"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Store it somewhere safe — it cannot be recovered later.
                </p>
              </div>
              <DialogFooter>
                <Button onClick={closeCreate}>Done</Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>New personal access token</DialogTitle>
                <DialogDescription>
                  Creates a long-lived token for automation. Revoke it any time from this page.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="space-y-1">
                  <Label htmlFor="pat-name" className="text-xs text-muted-foreground">
                    Name
                  </Label>
                  <Input
                    id="pat-name"
                    value={name}
                    maxLength={100}
                    placeholder="ci-pipeline"
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground">Permissions</Label>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="pat-permission-all"
                        checked={someSelected ? "indeterminate" : allSelected}
                        onCheckedChange={(checked) => toggleAllPermissions(checked === true)}
                      />
                      <Label htmlFor="pat-permission-all" className="cursor-pointer text-xs font-normal">
                        Select all permissions
                      </Label>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                    {PERSONAL_ACCESS_TOKEN_PERMISSIONS.map((permission) => (
                      <div key={permission} className="flex items-center gap-2">
                        <Checkbox
                          id={`pat-permission-${permission}`}
                          checked={permissions.includes(permission)}
                          onCheckedChange={(checked) =>
                            togglePermission(permission, checked === true)
                          }
                        />
                        <Label
                          htmlFor={`pat-permission-${permission}`}
                          className="cursor-pointer text-xs font-normal"
                        >
                          {permission}
                        </Label>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    No selection grants all permissions. Select specific permissions to restrict
                    this token.
                  </p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pat-expires-at" className="text-xs text-muted-foreground">
                    Expires at
                  </Label>
                  <Select
                    value={expiryOption}
                    onValueChange={(value) => setExpiryOption(value as PersonalAccessTokenExpiryOption)}
                  >
                    <SelectTrigger id="pat-expires-at">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAT_EXPIRY_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {createError && <p className="text-sm text-destructive">{createError}</p>}
              <DialogFooter>
                <Button variant="outline" onClick={closeCreate} disabled={create.isPending}>
                  Cancel
                </Button>
                <Button onClick={handleCreate} disabled={create.isPending}>
                  {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  Create token
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={tokenToRevoke !== null}
        onOpenChange={(open) => {
          if (!open && !revoke.isPending) setTokenToRevoke(null)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke token</DialogTitle>
            <DialogDescription>
              Revoke “{tokenToRevoke?.name}”? Automation using this token will stop working
              immediately. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {revokeError && <p className="text-sm text-destructive">{revokeError}</p>}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setTokenToRevoke(null)}
              disabled={revoke.isPending}
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleRevoke} disabled={revoke.isPending}>
              {revoke.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
