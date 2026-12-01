"use strict";


const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const IMAGES_DIR = path.join(__dirname, "img");
const MAX_WIDTH = 900;
const QUALITY = 80;

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(0)} КБ`;
}

async function main() {
  if (!fs.existsSync(IMAGES_DIR)) {
    console.error(`Папка не найдена: ${IMAGES_DIR}`);
    process.exit(1);
  }

  let converted = 0;
  let skipped = 0;
  let savedBytes = 0;

  for (const file of walk(IMAGES_DIR)) {
    if (!/\.(jpe?g|png)$/i.test(file)) continue;

    const target = file.replace(/\.(jpe?g|png)$/i, ".webp");

    if (fs.existsSync(target) && fs.statSync(target).mtimeMs >= fs.statSync(file).mtimeMs) {
      skipped++;
      continue;
    }

    try {
      await sharp(file)
        .rotate()
        .resize({ width: MAX_WIDTH, withoutEnlargement: true })
        .webp({ quality: QUALITY })
        .toFile(target);

      const before = fs.statSync(file).size;
      const after = fs.statSync(target).size;


      if (after >= before) {
        fs.unlinkSync(target);
        skipped++;
        console.log(`↷ ${path.relative(IMAGES_DIR, file)}: WebP не легче оригинала (${formatKb(before)}) — оставляем как есть`);
        continue;
      }

      savedBytes += before - after;
      converted++;

      console.log(`✓ ${path.relative(IMAGES_DIR, file)}: ${formatKb(before)} → ${formatKb(after)}`);
    } catch (error) {
      console.error(`✗ ${path.relative(IMAGES_DIR, file)}: ${error.message}`);
    }
  }

  console.log(
    `\nГотово. Сконвертировано: ${converted}, пропущено (уже готово): ${skipped}, ` +
    `сэкономлено: ${formatKb(savedBytes)}.`
  );
}

main();
