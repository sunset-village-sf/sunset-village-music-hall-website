// Bakes the "What's up" image's hero background: the dance-floor photo in
// grayscale, a Sea multiply tint and a flat ink overlay (rgba(24,48,46,.62)).
// Satori (the image renderer) can't do blend modes, so this runs once and the
// result is committed. Re-run after changing the photo:
//   node scripts/social-art.mjs
import sharp from 'sharp'

const W = 1080
const H = 440
const out = 'lib/server/social/art/hero.jpg'

const gray = await sharp('public/photos/hero-dancefloor.jpg').resize(W, H, { fit: 'cover', position: 'centre' }).grayscale().toBuffer()
const solid = (r, g, b, alpha = 1) => ({ create: { width: W, height: H, channels: 4, background: { r, g, b, alpha } } })
await sharp(gray)
  .composite([
    { input: await sharp(solid(14, 94, 102)).png().toBuffer(), blend: 'multiply' },
    { input: await sharp(solid(24, 48, 46, 0.62)).png().toBuffer(), blend: 'over' },
  ])
  .jpeg({ quality: 86 })
  .toFile(out)
console.log('wrote', out)
