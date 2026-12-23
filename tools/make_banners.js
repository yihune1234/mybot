/**
 * Draws the banner images in assets/banners. The bot does not need this to run.
 * Use it after changing a section title in src/i18n.
 *
 * In a separate folder:
 *   npm i @resvg/resvg-js lucide-static @fontsource/sora @fontsource/noto-sans-ethiopic
 *   convert the Sora 400/600/700 and Noto Sans Ethiopic 700 .woff2 files to .ttf there
 *   NODE_PATH=./node_modules FONT_DIR=. node <repo>/tools/make_banners.js
 *   convert the .png files to .jpg (quality 88) and delete the .png files
 *
 * Fonts: Sora and Noto Sans Ethiopic (SIL Open Font License). Icons: Lucide (ISC).
 */
const fs = require("fs");
const path = require("path");
const { Resvg } = require("@resvg/resvg-js");

const FONT_DIR = path.resolve(process.env.FONT_DIR || ".");
const OUT_DIR = path.resolve(__dirname, "..", "assets", "banners");
const ICON_DIR = path.join(path.dirname(require.resolve("lucide-static/package.json")), "icons");
const W = 1280;
const H = 480;

/** name: [icon, text key]. A key of null draws the company name and brand message. */
const BANNERS = {
  home: [null, null],
  about: ["building-2", "nav.about"],
  services: ["layers", "nav.services"],
  projects: ["folder-kanban", "nav.projects"],
  team: ["users", "nav.team"],
  contact: ["phone", "nav.contact"],
  support: ["headset", "nav.support"],
  announcements: ["megaphone", "nav.announcements"],
  products: ["package", "nav.products"],
  channels: ["radio", "nav.channels"],
  solutions: ["store", "solutions.title"],
  requests: ["clipboard-list", "nav.my_requests"],
  quote: ["file-pen-line", "nav.request_service"],
};

const escapeXML = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const lookup = (texts, key) => key.split(".").reduce((node, part) => node[part], texts);

/** Rows of rounded tiles that suggest connected systems. Fixed pattern, so every banner matches. */
function tiles() {
  const size = 92;
  const gap = 14;
  const lit = { "0,3": 0.16, "1,1": 0.1, "1,4": 0.22, "2,2": 0.07, "2,5": 0.12, "3,0": 0.05, "3,4": 0.09, "4,3": 0.14, "4,5": 0.06, "0,5": 0.08 };
  let out = "";
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 6; col++) {
      const fill = lit[`${row},${col}`] || 0.025;
      out += `<rect x="${690 + col * (size + gap)}" y="${-28 + row * (size + gap)}" width="${size}" height="${size}" rx="18" fill="#7CC4FF" fill-opacity="${fill}"/>`;
    }
  }
  return out;
}

function icon(name) {
  if (!name) return "";
  const body = fs.readFileSync(path.join(ICON_DIR, `${name}.svg`), "utf8").replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return `<rect x="934" y="130" width="220" height="220" rx="48" fill="#0E4A7E"/><rect x="934" y="130" width="220" height="220" rx="48" fill="none" stroke="#7CC4FF" stroke-opacity=".45" stroke-width="2"/>` +
    `<g transform="translate(984 180) scale(5)" fill="none" stroke="#FFFFFF" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}

function titleLines(text) {
  if (text.length <= 18) return [text];
  const words = text.split(" ");
  let best = [text];
  let width = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const longest = Math.max(...lines.map((line) => line.length));
    if (longest < width) [best, width] = [lines, longest];
  }
  return best;
}

function draw(iconName, title, lang) {
  const isHome = !title;
  const lines = isHome ? ["Ariiti Tech"] : titleLines(title);
  const longest = Math.max(...lines.map((line) => line.length));
  const size = isHome ? 104 : Math.min(84, Math.floor((lines.length > 1 ? 1180 : 1260) / longest));
  const lineHeight = size * 1.22;
  const middle = isHome ? 232 : lines.length > 1 ? 246 : 262;
  const first = middle - ((lines.length - 1) * lineHeight) / 2 + size * 0.34;
  const text = lines.map((line, i) => `<text x="80" y="${first + i * lineHeight}" font-size="${size}" font-weight="700" letter-spacing="${lang === "am" ? 0 : -1.5}">${escapeXML(line)}</text>`).join("");
  const label = isHome
    ? `<text x="84" y="338" font-size="29" font-weight="400" fill="#CFE6FA">Building digital solutions for better businesses.</text>`
    : `<text x="82" y="92" font-size="24" font-weight="600" letter-spacing="5" fill="#9FD3FF">ARIITI TECH</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#061F38"/><stop offset=".55" stop-color="#093053"/><stop offset="1" stop-color="#0D4777"/></linearGradient>
      <linearGradient id="fade" x1="0" y1="0" x2="1" y2="0"><stop offset=".5" stop-color="#07253F"/><stop offset=".8" stop-color="#07253F" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#bg)"/>${tiles()}<rect width="${W}" height="${H}" fill="url(#fade)" opacity=".75"/>
    ${icon(iconName)}
    <rect x="82" y="${isHome ? 388 : 392}" width="96" height="6" rx="3" fill="#4DB1FF"/>
    <g fill="#FFFFFF" font-family="Sora, Noto Sans Ethiopic">${text}${label}</g>
  </svg>`;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const fontFiles = fs.readdirSync(FONT_DIR).filter((file) => file.endsWith(".ttf")).map((file) => path.join(FONT_DIR, file));
for (const lang of ["en", "om", "am"]) {
  const texts = require(`../src/i18n/${lang}.json`).ui;
  for (const [name, [iconName, key]] of Object.entries(BANNERS)) {
    if (!key && lang !== "en") continue; // The company name is the same in every language.
    const svg = draw(iconName, key && lookup(texts, key), lang);
    const png = new Resvg(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Sora" } }).render().asPng();
    fs.writeFileSync(path.join(OUT_DIR, `${name}-${lang}.png`), png);
  }
}
