import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "public");
const svg = readFileSync(join(publicDir, "favicon.svg"));

const sizes = [
  { name: "favicon-32.png", size: 32 },
  { name: "favicon-48.png", size: 48 },
  { name: "apple-touch-icon.png", size: 180 },
  { name: "icon-192.png", size: 192 },
  { name: "icon-512.png", size: 512 },
  { name: "reelcruiter-logo.png", size: 512 },
];

for (const { name, size } of sizes) {
  await sharp(svg).resize(size, size).png().toFile(join(publicDir, name));
  console.log(`Wrote ${name}`);
}

// Maskable icon: full bleed navy background with the logo inside
// the central safe zone, so Android launchers can crop it to any
// shape (circle, squircle) without cutting the mark.
const maskableLogo = await sharp(svg).resize(410, 410).png().toBuffer();
await sharp({
  create: { width: 512, height: 512, channels: 4, background: "#1a2744" },
})
  .composite([{ input: maskableLogo, gravity: "center" }])
  .png()
  .toFile(join(publicDir, "icon-maskable-512.png"));
console.log("Wrote icon-maskable-512.png");

// Google and older browsers often request /favicon.ico first.
const icoPng = await sharp(svg).resize(48, 48).png().toBuffer();
writeFileSync(join(publicDir, "favicon.ico"), icoPng);
console.log("Wrote favicon.ico");
