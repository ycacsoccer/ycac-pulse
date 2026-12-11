/* Render the invoice to PDF locally. Canvas uses the device's fonts so the
   exported names and Japanese labels don't depend on PDF viewer fonts. */
(() => {
  const WIDTH = 595, HEIGHT = 842, SCALE = 2, MARGIN = 40;
  const RIGHT = WIDTH - MARGIN, BOTTOM = HEIGHT - MARGIN;
  const NAVY = "#112950", MUTED = "#536174", LINE = "#dbe1e7", PALE = "#f3f5f8", GOLD = "#f7f0df";

  function renderPages(invoice) {
    const pages = [];
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH * SCALE;
    canvas.height = HEIGHT * SCALE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = "top";
    let y;

    function font(size, weight = 400) {
      ctx.font = `${weight} ${size}px "Segoe UI", "Noto Sans CJK JP", "Yu Gothic", sans-serif`;
    }

    function text(value, x, top, { color = NAVY, align = "left" } = {}) {
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(String(value), x, top);
    }

    function wrap(value, width) {
      const lines = [];
      let line = "";
      const tokens = String(value).match(/\s+|\S+/gu) || [];
      for (const token of tokens) {
        if (line && ctx.measureText(line + token).width > width) {
          lines.push(line.trimEnd());
          line = "";
        }
        if (ctx.measureText(token).width <= width) {
          line += line ? token : token.trimStart();
          continue;
        }
        for (const char of token) {
          if (ctx.measureText(line + char).width > width) {
            lines.push(line);
            line = "";
          }
          line += char;
        }
      }
      if (line) lines.push(line.trimEnd());
      return lines;
    }

    function rule(top) {
      ctx.fillStyle = LINE;
      ctx.fillRect(MARGIN, top, RIGHT - MARGIN, 1);
    }

    function newPage() {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      font(10, 700);
      text("YC&AC Pulse", MARGIN, 36);
      text(invoice.reference, RIGHT, 36, { align: "right" });
      font(22, 700);
      y = 54;
      for (const line of wrap(invoice.title, RIGHT - MARGIN)) { text(line, MARGIN, y); y += 27; }
      font(13, 700);
      for (const line of wrap(invoice.matchName, RIGHT - MARGIN)) { text(line, MARGIN, y + 2); y += 17; }
      y += 14;
      rule(y);
      y += 15;
    }

    function finishPage() {
      font(9);
      text(String(pages.length + 1), RIGHT, HEIGHT - 25, { align: "right", color: MUTED });
      const url = canvas.toDataURL("image/jpeg", 0.93);
      if (!url.startsWith("data:image/jpeg;base64,")) throw new Error("Could not render PDF page");
      pages.push(Uint8Array.from(atob(url.split(",")[1]), (char) => char.charCodeAt(0)));
    }

    const pl = MARGIN + 9, pr = RIGHT - 9, qty = RIGHT - 114;
    const tableWidth = RIGHT - MARGIN;
    function tableHeader() {
      ctx.fillStyle = NAVY;
      ctx.fillRect(MARGIN, y, tableWidth, 26);
      font(10, 700);
      invoice.columns.forEach((label, index) => text(label, [pl, qty, pr][index], y + 8, { color: "#ffffff", align: index ? "right" : "left" }));
      y += 26;
    }

    newPage();
    const factWidth = tableWidth / 2;
    for (let i = 0; i < invoice.facts.length; i += 2) {
      let lines = 1;
      invoice.facts.slice(i, i + 2).forEach(([label, value], index) => {
        const x = MARGIN + index * factWidth;
        font(9, 700);
        text(label, x, y, { color: MUTED });
        font(11);
        const parts = wrap(value, factWidth - 12);
        parts.forEach((part, j) => text(part, x, y + 13 + j * 14));
        lines = Math.max(lines, parts.length);
      });
      y += 24 + lines * 14;
    }

    const cardWidth = tableWidth / invoice.cards.length;
    font(9, 700);
    const labels = invoice.cards.map(([label]) => wrap(label, cardWidth - 18));
    const cardHeight = 40 + Math.max(...labels.map((parts) => parts.length)) * 12;
    invoice.cards.forEach(([, value], index) => {
      const x = MARGIN + cardWidth * index;
      ctx.fillStyle = index ? PALE : GOLD;
      ctx.fillRect(x, y, cardWidth - 5, cardHeight);
      font(9, 700);
      labels[index].forEach((label, j) => text(label, x + 9, y + 9 + j * 12, { color: MUTED }));
      font(18, 700);
      text(value, x + 9, y + cardHeight - 28);
    });
    y += cardHeight + 14;
    font(10);
    for (const line of wrap(invoice.membership, tableWidth)) { text(line, MARGIN, y); y += 14; }
    y += 8;

    if (invoice.rateRows.length) {
      tableHeader();
      for (const { fee, players, subtotal } of invoice.rateRows) {
        font(10);
        const names = wrap(players.map(({ name }) => name).join(", "), qty - pl - 34);
        let offset = 0;
        do {
          if (y + 49 > BOTTOM) { finishPage(); newPage(); tableHeader(); }
          font(11, 700);
          text(fee, pl, y + 8);
          if (!offset) {
            text(players.length, qty, y + 8, { align: "right" });
            text(subtotal, pr, y + 8, { align: "right" });
          }
          const visible = names.slice(offset, offset + Math.floor((BOTTOM - y - 33) / 14));
          font(10);
          visible.forEach((name, index) => text(name, pl, y + 23 + index * 14, { color: MUTED }));
          y += 33 + visible.length * 14;
          rule(y);
          offset += visible.length;
        } while (offset < names.length);
      }
      if (y + 32 > BOTTOM) { finishPage(); newPage(); tableHeader(); }
      ctx.fillStyle = GOLD;
      ctx.fillRect(MARGIN, y + 1, tableWidth, 30);
      font(12, 700);
      text(invoice.tableTotal, pl, y + 9);
      text(invoice.count, qty, y + 9, { align: "right" });
      text(invoice.total, pr, y + 9, { align: "right" });
      y += 44;
    }
    font(10);
    for (const line of wrap(invoice.notes.join(" "), tableWidth)) {
      if (y + 14 > BOTTOM) { finishPage(); newPage(); font(10); }
      text(line, MARGIN, y, { color: MUTED });
      y += 14;
    }
    finishPage();
    return pages;
  }

  // Each page is a JPEG XObject. Offsets are measured in bytes, including
  // the image streams, so the PDF can be opened without repairing its index.
  function encodePdf(pages) {
    const encoder = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let length = 0;
    function write(part) {
      const bytes = typeof part === "string" ? encoder.encode(part) : part;
      chunks.push(bytes);
      length += bytes.length;
    }
    function object(...parts) {
      const id = offsets.length;
      offsets.push(length);
      write(`${id} 0 obj\n`);
      parts.forEach(write);
      write("\nendobj\n");
    }

    write("%PDF-1.4\n");
    object("<< /Type /Catalog /Pages 2 0 R >>");
    const kids = pages.map((_, index) => `${3 + index * 3} 0 R`).join(" ");
    object(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
    for (const img of pages) {
      const content = offsets.length + 1;
      object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /XObject << /Sheet ${content + 1} 0 R >> >> /Contents ${content} 0 R >>`);
      const paint = `q ${WIDTH} 0 0 ${HEIGHT} 0 0 cm /Sheet Do Q`;
      object(`<< /Length ${paint.length} >>\nstream\n`, paint, "\nendstream");
      object(`<< /Type /XObject /Subtype /Image /Width ${WIDTH * SCALE} /Height ${HEIGHT * SCALE} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`, img, "\nendstream");
    }
    const xref = length;
    write(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    offsets.slice(1).forEach((offset) => write(`${String(offset).padStart(10, "0")} 00000 n \n`));
    write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: "application/pdf" });
  }

  window.YCACSettlementPdf = { create: (invoice) => encodePdf(renderPages(invoice)) };
})();
