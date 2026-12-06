// Generates the original SVG artwork used as event imagery.
// Run with: node scripts/generate-art.js
// Replace the files in assets/img/events/ with real photography whenever
// you have it; the event data only references the file names.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../assets/img/events/', import.meta.url));
const W = 1200;
const H = 750;

const palettes = {
  music: { bg: '#171717', a: '#f47732', b: '#54b6a3', c: '#fdeadd' },
  tech: { bg: '#e2f3ef', a: '#171717', b: '#54b6a3', c: '#f47732' },
  food: { bg: '#fdeadd', a: '#f47732', b: '#171717', c: '#54b6a3' },
  arts: { bg: '#f1e4d6', a: '#171717', b: '#f47732', c: '#54b6a3' },
  business: { bg: '#1f2a28', a: '#54b6a3', b: '#f47732', c: '#f8f7f4' },
  sports: { bg: '#f47732', a: '#171717', b: '#f8f7f4', c: '#54b6a3' },
  education: { bg: '#f8f7f4', a: '#54b6a3', b: '#171717', c: '#f47732' },
  community: { bg: '#54b6a3', a: '#171717', b: '#fdeadd', c: '#f47732' },
};

const motifs = {
  music: ({ a, b, c }) => {
    const bars = Array.from({ length: 28 }, (_, i) => {
      const h = 60 + Math.abs(Math.sin(i * 0.7)) * 330 + (i % 3) * 20;
      const x = 70 + i * 38;
      return `<rect x="${x}" y="${H - h}" width="22" height="${h}" rx="11" fill="${i % 4 === 0 ? b : a}"/>`;
    }).join('');
    return `<circle cx="880" cy="230" r="150" fill="${c}"/>${bars}`;
  },
  tech: ({ a, b, c }) => {
    const dots = Array.from({ length: 11 * 7 }, (_, i) => {
      const x = 90 + (i % 11) * 100;
      const y = 80 + Math.floor(i / 11) * 100;
      return `<circle cx="${x}" cy="${y}" r="5" fill="${a}" opacity="0.35"/>`;
    }).join('');
    return `${dots}
      <rect x="250" y="190" width="700" height="380" rx="28" fill="${a}"/>
      <rect x="290" y="230" width="620" height="300" rx="14" fill="#fff"/>
      <path d="M350 430l70-70 70 70M560 400h200M560 450h140" stroke="${b}" stroke-width="22" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      <circle cx="960" cy="200" r="46" fill="${c}"/>`;
  },
  food: ({ a, b, c }) =>
    `<circle cx="600" cy="390" r="290" fill="#fff"/>
     <circle cx="600" cy="390" r="215" fill="${a}"/>
     <circle cx="600" cy="390" r="135" fill="#fff"/>
     <path d="M520 400c30-80 130-80 160 0" stroke="${c}" stroke-width="26" stroke-linecap="round" fill="none"/>
     <rect x="110" y="120" width="26" height="500" rx="13" fill="${b}"/>
     <rect x="1064" y="120" width="26" height="500" rx="13" fill="${b}"/>`,
  arts: ({ a, b, c }) =>
    `<path d="M170 700V380a170 170 0 0 1 340 0v320z" fill="${a}"/>
     <circle cx="720" cy="300" r="160" fill="${b}"/>
     <path d="M640 700l190-330 190 330z" fill="${c}"/>
     <rect x="520" y="500" width="150" height="200" fill="#fff"/>`,
  business: ({ a, b, c }) =>
    `${[0, 1, 2, 3, 4].map((i) => `<rect x="${150 + i * 190}" y="${560 - i * 90}" width="140" height="${190 + i * 90}" rx="16" fill="${i === 4 ? b : a}"/>`).join('')}
     <path d="M160 420L420 330 640 250 870 160 1040 90" stroke="${c}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
     <circle cx="1040" cy="90" r="22" fill="${c}"/>`,
  sports: ({ a, b, c }) =>
    `${[0, 1, 2, 3].map((i) => `<ellipse cx="600" cy="560" rx="${520 - i * 110}" ry="${330 - i * 70}" fill="none" stroke="${i % 2 ? b : a}" stroke-width="36"/>`).join('')}
     <circle cx="600" cy="300" r="44" fill="${c}"/>`,
  education: ({ a, b, c }) =>
    `<path d="M600 230c-90-70-250-70-380-20v380c130-50 290-50 380 20z" fill="${a}"/>
     <path d="M600 230c90-70 250-70 380-20v380c-130-50-290-50-380 20z" fill="${b}"/>
     <circle cx="600" cy="130" r="42" fill="${c}"/>`,
  community: ({ a, b, c }) => {
    const spots = [
      [300, 330, 110, a], [520, 300, 130, b], [760, 340, 120, c], [940, 320, 90, a],
      [420, 560, 100, c], [650, 570, 120, a], [860, 560, 90, b],
    ];
    return spots.map(([x, y, r, f]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`).join('');
  },
};

function svg(name) {
  const p = palettes[name];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
  <rect width="${W}" height="${H}" fill="${p.bg}"/>
  ${motifs[name](p)}
</svg>
`;
}

await mkdir(OUT, { recursive: true });
for (const name of Object.keys(palettes)) {
  await writeFile(`${OUT}${name}.svg`, svg(name));
}
console.log(`Wrote ${Object.keys(palettes).length} images to ${OUT}`);
