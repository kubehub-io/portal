"use client"

import { useMemo, useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  parseYamlDocuments,
  summarizeYamlDocuments,
  type ApplyResult,
} from "@/lib/yaml-apply"
import { CheckCircle, FileText, Loader2, XCircle } from "lucide-react"

export interface YamlApplyDialogProps {
  /** Decoded YAML content, exactly as it will be applied. */
  content: string
  clusterName?: string
  /** API discovery is still resolving resource types in the background. */
  discoveryLoading?: boolean
  open: boolean
  /** Apply the reviewed manifests. Per-document failures are reported as results. */
  onApply: () => Promise<ApplyResult[]>
  onClose: () => void
}

const ACTION_LABELS: Record<ApplyResult["action"], string> = {
  created: "Created",
  updated: "Updated",
  unchanged: "Unchanged",
  error: "Error",
}

export function YamlApplyDialog({
  content,
  clusterName,
  discoveryLoading = false,
  open,
  onApply,
  onClose,
}: YamlApplyDialogProps) {
  const [applying, setApplying] = useState(false)
  const [results, setResults] = useState<ApplyResult[] | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)

  const parsed = useMemo(() => {
    try {
      return { docs: parseYamlDocuments(content), parseError: null as string | null }
    } catch (e) {
      return {
        docs: [],
        parseError: e instanceof Error ? e.message : String(e),
      }
    }
  }, [content])

  const summaries = useMemo(
    () => (parsed.parseError ? [] : summarizeYamlDocuments(parsed.docs)),
    [parsed],
  )

  const hasReviewError =
    parsed.parseError !== null ||
    summaries.length === 0 ||
    summaries.some((summary) => summary.error)

  const handleOpenChange = (next: boolean) => {
    if (!next && !applying) onClose()
  }

  const handleApprove = async () => {
    if (applying || results) return
    setApplyError(null)
    setApplying(true)
    try {
      setResults(await onApply())
    } catch (e) {
      setApplyError(e instanceof Error ? e.message : String(e))
    } finally {
      setApplying(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Apply YAML from a link?
          </DialogTitle>
          <DialogDescription>
            This link contains YAML
            {clusterName ? (
              <>
                {" "}
                for the <strong>{clusterName}</strong> cluster
              </>
            ) : (
              ""
            )}
            . Nothing has been applied yet — review the manifests, then approve to apply them.
          </DialogDescription>
        </DialogHeader>

        {results ? (
          <>
            <p className="flex items-center gap-2 text-sm font-medium">
              <CheckCircle className="h-5 w-5 text-green-500" />
              Apply finished
            </p>
            <ul className="space-y-1.5">
              {results.map((result, i) =>
                result.action === "error" ? (
                  <li key={i} className="flex items-start gap-2 text-sm text-destructive">
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="break-all">{result.error}</span>
                  </li>
                ) : (
                  <li key={i} className="flex items-center gap-2 text-sm">
                    <CheckCircle className="h-4 w-4 shrink-0 text-green-500" />
                    <span>
                      {ACTION_LABELS[result.action]}{" "}
                      <span className="font-mono font-medium">
                        {result.kind}/{result.name}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {result.namespace || "cluster-scoped"}
                    </span>
                  </li>
                ),
              )}
            </ul>
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            {summaries.length > 0 && (
              <ul className="space-y-1.5">
                {summaries.map((summary, i) =>
                  summary.info ? (
                    <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono font-medium">
                        {summary.info.kind}/{summary.info.name}
                      </span>
                      <Badge variant="secondary">{summary.info.apiVersion}</Badge>
                      <span className="text-xs text-muted-foreground">
                        {summary.info.namespace || "cluster-scoped"}
                      </span>
                    </li>
                  ) : (
                    <li key={i} className="text-sm text-destructive">
                      Document {i + 1}: {summary.error}
                    </li>
                  ),
                )}
              </ul>
            )}

            <pre className="max-h-64 overflow-auto whitespace-pre rounded-md border bg-muted/50 p-3 font-mono text-xs">
              {content}
            </pre>

            <p className="text-sm text-muted-foreground">
              Approving applies these manifests with your account, so it can create or modify any
              resource you are permitted to manage. Only approve YAML you trust.
            </p>

            {parsed.parseError && (
              <p className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                This YAML could not be parsed: {parsed.parseError}
              </p>
            )}
            {!clusterName && (
              <p className="text-sm text-destructive">
                No active cluster is selected, so there is nowhere to apply this YAML.
              </p>
            )}
            {applyError && !parsed.parseError && (
              <p className="rounded-md border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {applyError}
              </p>
            )}
            {discoveryLoading && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" />
                Resolving resource types in the background…
              </p>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={onClose} disabled={applying}>
                Cancel
              </Button>
              <Button
                onClick={handleApprove}
                disabled={applying || hasReviewError || discoveryLoading || !clusterName}
              >
                {applying && <Loader2 className="h-4 w-4 animate-spin" />}
                {applying ? "Applying..." : "Approve & apply"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
