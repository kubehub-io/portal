import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { GroupIcon } from "@/components/layout/group-icon"

describe("GroupIcon", () => {
  it("renders the system logo for system groups", () => {
    const { container } = render(<GroupIcon id="fluxcd" />)
    const img = container.querySelector("img")
    expect(img?.getAttribute("alt")).toBe("Flux")
    expect(img?.getAttribute("src")).toContain("flux")
  })

  it("renders a lucide glyph for sidebar groups", () => {
    const { container } = render(<GroupIcon id="workloads" />)
    expect(container.querySelector("img")).toBeNull()
    expect(container.querySelector("svg")).not.toBeNull()
  })

  it("renders nothing for unknown or missing ids", () => {
    expect(render(<GroupIcon id="no-such-group" />).container.firstChild).toBeNull()
    expect(render(<GroupIcon id={undefined} />).container.firstChild).toBeNull()
  })
})
