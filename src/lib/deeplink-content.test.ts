import { describe, expect, it } from "vitest"
import {
  decodeBase64Content,
  toShellInput,
  toVisibleCommandText,
} from "@/lib/deeplink-content"

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64")
const b64url = (text: string) => Buffer.from(text, "utf8").toString("base64url")

describe("decodeBase64Content", () => {
  it("decodes standard base64 shell commands", () => {
    expect(decodeBase64Content(b64("kubectl get pods -n default"))).toBe(
      "kubectl get pods -n default",
    )
  })

  it("decodes base64url without padding", () => {
    expect(decodeBase64Content(b64url("echo 'héllo ✓'"))).toBe("echo 'héllo ✓'")
  })

  it("restores a + mangled into a space by query decoding", () => {
    const mangled = b64("echo a+b").replace(/\+/g, " ")
    expect(decodeBase64Content(mangled)).toBe("echo a+b")
  })

  it("decodes multi-line YAML", () => {
    const yamlText = "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: demo\n"
    expect(decodeBase64Content(b64(yamlText))).toBe(yamlText)
  })

  it("returns null for missing or malformed input", () => {
    expect(decodeBase64Content(null)).toBeNull()
    expect(decodeBase64Content(undefined)).toBeNull()
    expect(decodeBase64Content("")).toBeNull()
    expect(decodeBase64Content("not base64!!!")).toBeNull()
    expect(decodeBase64Content("a")).toBeNull()
    // Valid base64 of invalid UTF-8 bytes.
    expect(decodeBase64Content(Buffer.from([0xff, 0xfe]).toString("base64"))).toBeNull()
  })
})

describe("toVisibleCommandText", () => {
  it("leaves ordinary commands unchanged", () => {
    expect(toVisibleCommandText("kubectl get pods\necho done\tok")).toBe(
      "kubectl get pods\necho done\tok",
    )
  })

  it("makes escape sequences visible for review", () => {
    expect(toVisibleCommandText("echo \u001b[31mred")).toBe("echo \\x1B[31mred")
  })
})

describe("toShellInput", () => {
  it("appends a carriage return to a single-line command", () => {
    expect(toShellInput("kubectl get pods")).toBe("kubectl get pods\r")
  })

  it("leaves newline-terminated input unchanged", () => {
    expect(toShellInput("kubectl get pods\n")).toBe("kubectl get pods\n")
    expect(toShellInput("echo a\necho b\n")).toBe("echo a\necho b\n")
  })
})
