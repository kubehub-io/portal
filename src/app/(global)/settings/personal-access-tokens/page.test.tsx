import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createPersonalAccessToken,
  listPersonalAccessTokens,
  revokePersonalAccessToken,
  type PersonalAccessTokenInfo,
} from "@/lib/api/control-plane"
import { useAuthStore } from "@/stores/auth-store"
import PersonalAccessTokensPage from "./page"

vi.mock("@/lib/api/control-plane", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/control-plane")>()),
  listPersonalAccessTokens: vi.fn(),
  createPersonalAccessToken: vi.fn(),
  revokePersonalAccessToken: vi.fn(),
}))

const listMock = vi.mocked(listPersonalAccessTokens)
const createMock = vi.mocked(createPersonalAccessToken)
const revokeMock = vi.mocked(revokePersonalAccessToken)

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

function tokenInfo(overrides: Partial<PersonalAccessTokenInfo> = {}): PersonalAccessTokenInfo {
  return {
    id: "pat-1",
    name: "ci-pipeline",
    permissions: ["cluster:create"],
    createdAt: "2026-01-01T00:00:00.000Z",
    expiresAt: null,
    revokedAt: null,
    ...overrides,
  }
}

beforeEach(() => {
  listMock.mockReset()
  createMock.mockReset()
  revokeMock.mockReset()
  useAuthStore.setState({ accessToken: "token", isAuthenticated: true })
})

describe("PersonalAccessTokensPage", () => {
  it("lists tokens with permissions and status", async () => {
    listMock.mockResolvedValue([tokenInfo()])

    render(<PersonalAccessTokensPage />, { wrapper })

    expect(await screen.findByText("ci-pipeline")).toBeInTheDocument()
    expect(screen.getByText("cluster:create")).toBeInTheDocument()
    expect(screen.getByText("Active")).toBeInTheDocument()
    expect(screen.getByText("Never")).toBeInTheDocument()
  })

  it("creates a token and shows the secret only in the create response", async () => {
    listMock.mockResolvedValue([])
    createMock.mockResolvedValue({
      id: "pat-2",
      name: "nightly",
      token: "pat-secret-123",
      token_type: "Bearer",
      permissions: ["cluster:create"],
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: null,
    })
    render(<PersonalAccessTokensPage />, { wrapper })
    await screen.findByText("No personal access tokens yet")

    fireEvent.click(screen.getByRole("button", { name: /new token/i }))
    fireEvent.change(screen.getByLabelText(/^name$/i), { target: { value: "nightly" } })
    fireEvent.click(screen.getByRole("button", { name: /create token/i }))

    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({ name: "nightly", permissions: undefined }),
      ),
    )
    expect(await screen.findByDisplayValue("pat-secret-123")).toBeInTheDocument()
    expect(screen.getByText(/will not be shown again/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    await waitFor(() => expect(screen.queryByDisplayValue("pat-secret-123")).not.toBeInTheDocument())
  })

  it("revokes a token after confirmation", async () => {
    listMock.mockResolvedValue([tokenInfo()])
    revokeMock.mockResolvedValue(undefined)
    render(<PersonalAccessTokensPage />, { wrapper })
    await screen.findByText("ci-pipeline")

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }))
    expect(await screen.findByText(/cannot be undone/i)).toBeInTheDocument()

    const revokeButtons = screen.getAllByRole("button", { name: "Revoke" })
    fireEvent.click(revokeButtons[revokeButtons.length - 1])

    await waitFor(() => expect(revokeMock).toHaveBeenCalledWith("pat-1"))
    await waitFor(() => expect(screen.queryByText(/cannot be undone/i)).not.toBeInTheDocument())
  })

  it("hides the revoke action for already-revoked tokens", async () => {
    listMock.mockResolvedValue([tokenInfo({ revokedAt: "2026-02-01T00:00:00.000Z" })])

    render(<PersonalAccessTokensPage />, { wrapper })

    expect(await screen.findByText("Revoked")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument()
  })
})
