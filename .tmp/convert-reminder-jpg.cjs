const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const sharp = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1110-778-0_26.1110.778.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/sharp');

(async () => {
  const folder = path.resolve('pages/tabBar/main/Reminders/assets');
  const sources = fs.readdirSync(folder).filter(file => file.endsWith('.svg')).sort();
  const tiles = [];
  for (const [index, file] of sources.entries()) {
    const backgrounds = { 'bp-hero.svg': '#edf8ff', 'calendar.svg': '#eaf7ff', 'health.svg': '#f4faff', 'bulb.svg': '#e7f2ff' };
    const background = backgrounds[file] || '#ffffff';
    const target = path.join(folder, file.replace(/\.svg$/, '.jpg'));
    await sharp(path.join(folder, file), { density: 432 })
      .flatten({ background })
      .jpeg({ quality: 96, chromaSubsampling: '4:4:4' })
      .toFile(target);
    const meta = await sharp(target).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.channels, 3);
    assert.ok(meta.width >= 384 && meta.height >= 384);
    const tile = await sharp(target).resize(220, 180, { fit: 'contain', background: '#ffffff' }).png().toBuffer();
    const label = Buffer.from(`<svg width="240" height="30"><text x="120" y="21" text-anchor="middle" font-family="Arial" font-size="16">${path.basename(target)}</text></svg>`);
    const left = (index % 4) * 240;
    const top = Math.floor(index / 4) * 220;
    tiles.push({ input: tile, left: left + 10, top }, { input: label, left, top: top + 185 });
    console.log(path.basename(target), `${meta.width}x${meta.height}`, `${fs.statSync(target).size} bytes`);
  }
  await sharp({ create: { width: 960, height: Math.ceil(sources.length / 4) * 220, channels: 3, background: '#ffffff' } })
    .composite(tiles).jpeg({ quality: 94 }).toFile('.tmp/reminder-jpg-contact-sheet.jpg');
})().catch(error => { console.error(error); process.exitCode = 1; });
