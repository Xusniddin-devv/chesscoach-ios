// Exports the iOS art (App/Resources/Assets.xcassets) into web/public/assets/.
//
//   pieces/<set>/<wk|bq|...>.webp   classic (the default set) + glass/marble/metal/wood (256 px)
//   characters/<family|heroes>/<wk|...>.webp                             (256 px)
//   boards/<ice|marble|walnut>.webp                                      (1024 px)
//   coach/<pose>.webp   neutral, pleased, concerned, thinking (holiday poses skipped, 400 px)
//   bots/<id>.webp                                                       (256 px)
//   icons/<name>.svg    Icons8 templates: fill="currentColor", usable as CSS mask-image
//   app/                PWA icons 192/512 + maskable 512, apple-touch-icon 180; public/favicon.ico
//
// Each imageset's Contents.json names its files; the highest scale is used. Needs `sharp`
// (devDependency). Run with `npm run export:assets`; the output is committed.
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const xcassets = join(web, '..', 'App/Resources/Assets.xcassets')
const out = join(web, 'public/assets')

/** The best source file of an imageset: highest scale, else the only file. */
function bestFile(imageset) {
  const contents = JSON.parse(readFileSync(join(imageset, 'Contents.json'), 'utf8'))
  const images = (contents.images ?? []).filter((i) => i.filename)
  if (images.length === 0) return undefined
  const scale = (i) => Number.parseFloat(i.scale ?? '1') || 1
  images.sort((a, b) => scale(b) - scale(a))
  return join(imageset, images[0].filename)
}

function imagesets(dir) {
  return readdirSync(dir)
    .filter((n) => n.endsWith('.imageset'))
    .sort()
    .map((n) => ({ name: n.replace(/\.imageset$/, ''), path: join(dir, n) }))
}

let total = 0
let count = 0
async function toWebp(src, dst, size, quality = 86) {
  mkdirSync(dirname(dst), { recursive: true })
  await sharp(src)
    .resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true })
    .webp({ quality, alphaQuality: 90, effort: 6 })
    .toFile(dst)
  total += statSync(dst).size
  count++
}

async function exportSet(dir, dstDir, size) {
  for (const s of imagesets(dir)) {
    const src = bestFile(s.path)
    if (src) await toWebp(src, join(dstDir, `${s.name}.webp`), size)
  }
}

rmSync(out, { recursive: true, force: true })

// Pieces: the default set (iOS `PieceSet.classic`) and the four alternative sets.
await exportSet(join(xcassets, 'Pieces'), join(out, 'pieces/classic'), 256)
for (const set of ['Glass', 'Marble', 'Metal', 'Wood']) {
  await exportSet(join(xcassets, 'Pieces', set), join(out, 'pieces', set.toLowerCase()), 256)
}
for (const set of ['Family', 'Heroes']) {
  await exportSet(join(xcassets, 'Characters', set), join(out, 'characters', set.toLowerCase()), 256)
}

for (const s of imagesets(join(xcassets, 'Boards'))) {
  await toWebp(bestFile(s.path), join(out, 'boards', `${s.name}.webp`), 1024, 82)
}

for (const s of imagesets(join(xcassets, 'Coach'))) {
  if (s.name.endsWith('-holiday')) continue
  await toWebp(bestFile(s.path), join(out, 'coach', `${s.name}.webp`), 400)
}

await exportSet(join(xcassets, 'Bots'), join(out, 'bots'), 256)

// Icons: potrace SVG templates. Black fills become currentColor so an inline <svg> takes the
// text colour; as files they also work as CSS mask-image. Brand logos keep their colours.
mkdirSync(join(out, 'icons'), { recursive: true })
for (const s of imagesets(join(xcassets, 'Icons'))) {
  const src = bestFile(s.path)
  if (!src || !src.endsWith('.svg')) continue
  let svg = readFileSync(src, 'utf8')
  svg = svg
    .replace(/<\?xml[^>]*>\s*/, '')
    .replace(/<!DOCTYPE[^>]*>\s*/s, '')
    .replace(/<metadata>[\s\S]*?<\/metadata>\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
  const brand = s.name === 'chesscom' || s.name === 'lichess'
  if (!brand) svg = svg.replace(/fill="#0+"/gi, 'fill="currentColor"').replace(/fill="black"/gi, 'fill="currentColor"')
  const dst = join(out, 'icons', `${s.name}.svg`)
  writeFileSync(dst, svg + '\n')
  total += statSync(dst).size
  count++
}

// App icon → PWA icons. The iOS icon is a full-bleed square, which is what Android masks.
const appIcon = bestFile(join(xcassets, 'AppIcon.appiconset'))
mkdirSync(join(out, 'app'), { recursive: true })
async function png(size, name) {
  const dst = join(out, 'app', name)
  await sharp(appIcon).resize(size, size).png({ compressionLevel: 9, palette: false }).toFile(dst)
  total += statSync(dst).size
  count++
}
await png(192, 'icon-192.png')
await png(512, 'icon-512.png')
await png(512, 'icon-maskable-512.png')
await png(180, 'apple-touch-icon.png')

// favicon.ico: one 32 px PNG inside an ICO container.
const fav = await sharp(appIcon).resize(32, 32).png().toBuffer()
const header = Buffer.alloc(22)
header.writeUInt16LE(0, 0) // reserved
header.writeUInt16LE(1, 2) // type: icon
header.writeUInt16LE(1, 4) // one image
header.writeUInt8(32, 6) // width
header.writeUInt8(32, 7) // height
header.writeUInt8(0, 8) // palette
header.writeUInt8(0, 9) // reserved
header.writeUInt16LE(1, 10) // planes
header.writeUInt16LE(32, 12) // bpp
header.writeUInt32LE(fav.length, 14) // size
header.writeUInt32LE(22, 18) // offset
writeFileSync(join(web, 'public/favicon.ico'), Buffer.concat([header, fav]))

console.log(`assets: ${count} files, ${(total / 1024).toFixed(0)} KB in public/assets (${basename(out)})`)
