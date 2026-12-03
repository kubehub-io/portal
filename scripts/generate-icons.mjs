import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const source = new URL("../public/kubehub-logo.svg", import.meta.url)
const svg = await readFile(source)

// iOS only accepts raster touch icons, so derive the PNG from the SVG source.
await sharp(svg, { density: 384 })
  .resize(180, 180, {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  })
  .png()
  .toFile(fileURLToPath(new URL("../public/apple-icon.png", import.meta.url)))

console.log("generated public/apple-icon.png from public/kubehub-logo.svg")
