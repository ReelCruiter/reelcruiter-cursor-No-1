import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "public");
// Final logo source of truth: public/favicon.svg carries the exact
// sign-in page LogoMark paths (navy rounded square, white R, orange
// play triangle inside the R bowl). Every raster logo/icon below is
// regenerated from it so the home-screen icon, favicon, email and
// social images can never drift back to the older mark whose
// triangle stuck out past the R.
const svg = readFileSync(join(publicDir, "favicon.svg"));

const sizes = [
  { name: "favicon-32.png", size: 32 },
  { name: "favicon-48.png", size: 48 },
  { name: "icon-192.png", size: 192 },
  { name: "icon-512.png", size: 512 },
  { name: "reelcruiter-logo.png", size: 512 },
];

for (const { name, size } of sizes) {
  await sharp(svg).resize(size, size).png().toFile(join(publicDir, name));
  console.log(`Wrote ${name}`);
}

// Apple touch icon must be opaque: iOS fills transparency itself,
// so flatten the rounded corners onto the brand navy.
await sharp(svg)
  .resize(180, 180)
  .flatten({ background: "#1a2744" })
  .png()
  .toFile(join(publicDir, "apple-touch-icon.png"));
console.log("Wrote apple-touch-icon.png");

// Maskable icon: full bleed navy background with the logo inside
// the central safe zone, so Android launchers can crop it to any
// shape (circle, squircle) without cutting the mark.
const maskableLogo = await sharp(svg).resize(410, 410).png().toBuffer();
await sharp({
  create: { width: 512, height: 512, channels: 4, background: "#1a2744" },
})
  .composite([{ input: maskableLogo, gravity: "center" }])
  .flatten({ background: "#1a2744" })
  .png()
  .toFile(join(publicDir, "icon-maskable-512.png"));
console.log("Wrote icon-maskable-512.png");

// Bundled asset copy, kept in step with the same final mark.
await sharp(svg)
  .resize(1254, 1254)
  .png()
  .toFile(join(root, "src", "assets", "reelcruiter-logo.png"));
console.log("Wrote src/assets/reelcruiter-logo.png");

// Google and older browsers often request /favicon.ico first.
const icoPng = await sharp(svg).resize(48, 48).png().toBuffer();
writeFileSync(join(publicDir, "favicon.ico"), icoPng);
console.log("Wrote favicon.ico");
