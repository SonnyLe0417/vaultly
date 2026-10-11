const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const dir = path.join(__dirname, '..', 'fixtures');
const escape = text => text.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);
async function main() {
  fs.mkdirSync(dir, { recursive: true });
  const manifest = [];
  for (let i = 0; i < 20; i++) {
    const format = ['png', 'jpg', 'webp', 'pdf'][i % 4];
    const merchant = `Synthetic Store ${i + 1}`;
    const total = (24.50 + i).toFixed(2);
    const date = `2026-09-${String(i + 1).padStart(2, '0')}`;
    let currency = 'USD', dateText = date, warning = null, expectedDate = date;
    if (i >= 12 && i <= 15) {
      dateText = ['03/04/2026', '01/02/2026', '06/07/26', '08/09/2026'][i - 12];
      expectedDate = null; warning = 'ambiguous_date';
    }
    if (i === 16 || i === 17) { currency = i === 16 ? 'CAD' : 'EUR'; warning = 'non_usd'; }
    let lines = [merchant, 'RECEIPT', `Purchase date: ${dateText}`, `Currency: ${currency}`,
      'Headphones       20.00', 'USB Cable         5.00', 'Subtotal         25.00',
      'Discount         -2.00', `${i === 10 ? 'Tax and fees' : 'Sales tax'}      ${(Number(total) - 23).toFixed(2)}`,
      `FINAL TOTAL ${currency} ${total}`, `Cash tendered ${currency} 100.00`,
      `Change ${currency} ${(100 - Number(total)).toFixed(2)}`, 'Thank you'];
    if (i < 12) lines.splice(2, 0, 'Location: United States');
    if (i === 19) lines = ['Meeting notes', 'Remember to water the plants', 'There is no purchase or receipt here'];
    const filename = `receipt-${String(i + 1).padStart(2, '0')}.${format}`;
    if (format === 'pdf') {
      const pdf = await PDFDocument.create(); const font = await pdf.embedFont(StandardFonts.Courier);
      const page = pdf.addPage([450, 650]);
      lines.forEach((line, n) => page.drawText(line, { x: 30, y: 610 - n * 34, font, size: 15 }));
      fs.writeFileSync(path.join(dir, filename), await pdf.save());
    } else {
      const text = lines.map((line, n) => `<text x="35" y="${55 + n * 50}" font-size="25" font-family="monospace" fill="black">${escape(line)}</text>`).join('');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="850"><rect width="760" height="850" fill="white"/>${text}</svg>`;
      let image = sharp(Buffer.from(svg));
      if (i === 18) image = image.blur(25);
      image = format === 'jpg' ? image.jpeg({ quality: 95 }) : format === 'webp' ? image.webp({ quality: 95 }) : image.png();
      await image.toFile(path.join(dir, filename));
    }
    const unreadable = i >= 18;
    manifest.push({ filename, mime: { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' }[format],
      expected: { merchant: unreadable ? null : merchant, total: unreadable || currency !== 'USD' ? null : total,
        tax: unreadable || currency !== 'USD' || i === 10 ? null : (Number(total) - 23).toFixed(2),
        savings: unreadable || currency !== 'USD' ? null : '2.00',
        purchased_on: unreadable ? null : expectedDate, currency: unreadable ? null : currency },
      items: unreadable ? [] : ['Headphones', 'USB Cable'], warning: unreadable ? 'unreadable' : warning });
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('Created 20 labeled synthetic receipt fixtures.');
}
main().catch(() => { console.error('Could not generate fixtures.'); process.exitCode = 1; });
