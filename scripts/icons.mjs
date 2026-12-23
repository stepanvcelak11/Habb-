// Vygeneruje ikony do public/icons: node scripts/icons.mjs
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
const mark = (r, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><clipPath id="c"><circle cx="${256 - r * 0.55}" cy="256" r="${r}"/></clipPath></defs>${bg}
<circle cx="${256 - r * 0.55}" cy="256" r="${r}" fill="#35b88d"/><circle cx="${256 + r * 0.55}" cy="256" r="${r}" fill="#ee8a4c"/><circle cx="${256 + r * 0.55}" cy="256" r="${r}" fill="#fdf6e3" clip-path="url(#c)"/></svg>`;
const full = '<rect width="512" height="512" fill="#0f3d30"/>', round = '<rect width="512" height="512" rx="112" fill="#0f3d30"/>';
mkdirSync('public/icons', { recursive: true });
const out = (svg, size, name) => sharp(Buffer.from(svg)).resize(size, size).png().toFile(`public/icons/${name}.png`);
await Promise.all([
  out(mark(128, round), 192, 'icon-192'), out(mark(128, round), 512, 'icon-512'),
  out(mark(104, full), 512, 'maskable-512'), out(mark(122, full), 180, 'apple-touch-icon'),
  out(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><circle cx="170" cy="256" r="150" fill="#fff"/><circle cx="342" cy="256" r="138" fill="none" stroke="#fff" stroke-width="26"/></svg>`, 96, 'badge'),
]);
