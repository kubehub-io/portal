import { readFile, writeFile } from "node:fs/promises"
import sharp from "sharp"

const assetsDir = new URL("../src/assets/", import.meta.url)
const publicDir = new URL("../public/", import.meta.url)

const [logo, logoBlack] = await Promise.all([
  readFile(new URL("logo.svg", assetsDir)),
  readFile(new URL("logo-black.svg", assetsDir)),
])

/**
 * Small favicons need the simplified square mark; larger icons use the full
 * logo. Render each source at a density high enough for the requested size.
 */
async function renderPng(svg, size, density) {
  return sharp(svg, { density })
    .resize(size, size, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png({ compressionLevel: 9 })
    .toBuffer()
}

const favicon16 = await renderPng(logoBlack, 16, 2400)
const favicon32 = await renderPng(logoBlack, 32, 2400)

const outputs = {
  "favicon-16x16.png": favicon16,
  "favicon-32x32.png": favicon32,
  "apple-icon.png": await renderPng(logo, 180, 384),
  "icon-192x192.png": await renderPng(logo, 192, 384),
  "icon-512x512.png": await renderPng(logo, 512, 384),
  "favicon.svg": logo,
}

/** ICO files may embed PNG images. 16/32 use the small mark, 48 the full logo. */
function buildIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)

  let offset = 6 + images.length * 16
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size === 256 ? 0 : size, 0)
    entry.writeUInt8(size === 256 ? 0 : size, 1)
    entry.writeUInt8(0, 2)
    entry.writeUInt8(0, 3)
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(data.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += data.length
    return entry
  })

  return Buffer.concat([header, ...entries, ...images.map(({ data }) => data)])
}

outputs["favicon.ico"] = buildIco([
  { size: 16, data: favicon16 },
  { size: 32, data: favicon32 },
  { size: 48, data: await renderPng(logo, 48, 384) },
])

for (const [name, data] of Object.entries(outputs)) {
  await writeFile(new URL(name, publicDir), data)
}

console.log(`generated ${Object.keys(outputs).length} icon files in public/ from src/assets/`)
