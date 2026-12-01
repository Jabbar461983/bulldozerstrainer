import { jsPDF } from 'jspdf';
import type { ChecklistRow } from './api';
import { buildChecklistItemTree } from './itemTree';

// Checkliste als Druckvorlage zum Abhaken (A4 hoch) im Bulldozers-Design:
// schwarzer Kopf mit Logo, grüne Abschnitts-Balken, echte Kästchen zum
// Ankreuzen und eine Visum-Spalte pro Punkt.

const NAV: [number, number, number] = [14, 16, 15];
const GREEN: [number, number, number] = [0, 112, 87];
const GOLD: [number, number, number] = [201, 162, 39];
const TEXT: [number, number, number] = [17, 22, 20];
const MUTED: [number, number, number] = [91, 102, 96];
const BORDER: [number, number, number] = [205, 211, 206];
const ZEBRA: [number, number, number] = [244, 245, 243];

const MARGIN = 14;
const VISUM_WIDTH = 20;
const BOX = 4.2;
const LINE = 4.3;
const MIN_ROW = 6.6;

// Die Standardschrift kennt nur den Windows-1252-Zeichensatz. Andere Zeichen
// (z.B. ☐ oder Emojis) würden den ganzen Text unleserlich machen.
const REPLACEMENTS: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '‚': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '–': '-',
  '—': '-',
  '…': '...',
  '→': '->',
  ' ': ' ',
};

function clean(text: string): string {
  return Array.from(text)
    .map((ch) => {
      if (REPLACEMENTS[ch] !== undefined) return REPLACEMENTS[ch];
      const code = ch.codePointAt(0) ?? 0;
      if (code === 0x20ac || code === 0x2022) return ch; // € und • sind enthalten
      return code > 0xff ? '' : ch;
    })
    .join('')
    .trim();
}

function loadLogo(url: string): Promise<{ dataUrl: string; ratio: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        // Auf 240 px Höhe verkleinern - reicht für den Druck und hält das PDF klein.
        const scale = Math.min(1, 240 / img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        // PNG, damit der transparente Rand auf dem schwarzen Kopf nicht weiss wird.
        resolve({ dataUrl: canvas.toDataURL('image/png'), ratio: img.naturalWidth / img.naturalHeight });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function exportChecklistPdf(checklist: ChecklistRow, teamNames: string[] = []): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentRight = pageWidth - MARGIN;
  const bottomLimit = pageHeight - 18;
  const title = clean(checklist.title);
  const logo = await loadLogo('/logo-bulldozers_farbig.png');

  function setColor(rgb: [number, number, number]) {
    doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  }

  // ---------- Kopf (erste Seite gross, Folgeseiten schmal) ----------
  function drawHeader(first: boolean): number {
    const height = first ? 30 : 14;
    doc.setFillColor(...NAV);
    doc.rect(0, 0, pageWidth, height, 'F');
    doc.setFillColor(...GOLD);
    doc.rect(0, height, pageWidth, 0.8, 'F');

    let textX = MARGIN;
    if (logo) {
      const logoH = first ? 20 : 9;
      const logoW = logoH * logo.ratio;
      doc.addImage(logo.dataUrl, 'PNG', MARGIN, (height - logoH) / 2, logoW, logoH);
      textX = MARGIN + logoW + 4;
    }
    if (first) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...GOLD);
      doc.text('BULLDOZERS  ·  CHECKLISTE', textX, 11);
      doc.setFontSize(16);
      doc.setTextColor(255, 255, 255);
      const titleLines = doc.splitTextToSize(title, contentRight - textX) as string[];
      doc.text(titleLines.slice(0, 2), textX, 18.5);
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(255, 255, 255);
      doc.text(title, textX, 8.8, { maxWidth: contentRight - textX });
    }
    return height + 8;
  }

  let y = drawHeader(true);

  // ---------- Beschreibung + Angaben ----------
  if (checklist.description) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    setColor(MUTED);
    const lines = doc.splitTextToSize(clean(checklist.description), contentRight - MARGIN) as string[];
    doc.text(lines, MARGIN, y);
    y += lines.length * 4.4 + 3;
  }

  const meta: string[] = [];
  if (checklist.is_global) meta.push('Alle Teams');
  else if (teamNames.length > 0) meta.push(teamNames.map(clean).join(', '));
  meta.push(`${checklist.items.filter((i) => !i.is_section).length} Punkte`);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  setColor(MUTED);
  doc.text(meta.join('  •  '), MARGIN, y);
  y += 6;

  // Ausfüllfelder
  const fieldGap = 6;
  const fieldWidth = (contentRight - MARGIN - 2 * fieldGap) / 3;
  ['Datum', 'Team / Anlass', 'Verantwortlich'].forEach((label, i) => {
    const x = MARGIN + i * (fieldWidth + fieldGap);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    setColor(MUTED);
    doc.text(label.toUpperCase(), x, y);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.line(x, y + 7, x + fieldWidth, y + 7);
  });
  y += 14;

  // Spaltenkopf
  function drawColumnHead() {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    setColor(MUTED);
    doc.text('ERLEDIGT', MARGIN, y);
    doc.text('VISUM', contentRight - VISUM_WIDTH / 2, y, { align: 'center' });
    y += 2.5;
  }
  drawColumnHead();

  // Aktueller Abschnitt (pro Ebene), damit nach einem Seitenumbruch klar ist, wo es weitergeht.
  let sectionPath: string[] = [];

  function newPage(continuesSection: boolean) {
    doc.addPage();
    y = drawHeader(false);
    drawColumnHead();
    if (continuesSection && sectionPath.length > 0) {
      y += 1.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      setColor(GREEN);
      doc.text(`${sectionPath.join('  ·  ').toUpperCase()}  (FORTSETZUNG)`, MARGIN, y + 2.5);
      y += 5;
    }
  }

  // ---------- Punkte ----------
  const textX0 = MARGIN + BOX + 3;
  const textRight = contentRight - VISUM_WIDTH - 3;
  let zebra = false;

  const nodes = buildChecklistItemTree(checklist.items);
  nodes.forEach(({ item, depth }, index) => {
    const label = clean(item.title);
    if (item.is_section) {
      const isMain = depth === 0;
      const sectionH = isMain ? 7.5 : 6;
      // Überschrift nie allein am Seitenende
      if (y + sectionH + 10 > bottomLimit) newPage(false);
      sectionPath = [...sectionPath.slice(0, depth), label];
      y += isMain ? 2.5 : 1;
      if (isMain) {
        doc.setFillColor(...GREEN);
        doc.rect(MARGIN, y, contentRight - MARGIN, sectionH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(255, 255, 255);
        doc.text(label.toUpperCase(), MARGIN + 3, y + 5.2);
      } else {
        const x = MARGIN + (depth - 1) * 5;
        doc.setFillColor(...GOLD);
        doc.rect(x, y + 1, 1.2, sectionH - 2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        setColor(TEXT);
        doc.text(label, x + 3.5, y + 4.3);
        doc.setDrawColor(...BORDER);
        doc.setLineWidth(0.2);
        doc.line(x, y + sectionH, contentRight, y + sectionH);
      }
      y += sectionH;
      zebra = false;
      return;
    }

    const indent = Math.max(0, depth - 1) * 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const lines = doc.splitTextToSize(label, textRight - (textX0 + indent)) as string[];
    const rowH = Math.max(MIN_ROW, lines.length * LINE + 2.4);
    if (y + rowH > bottomLimit) newPage(true);
    // Seitenkopf setzt eine andere Schrift - für den Punkt wieder zurücksetzen
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);

    if (zebra) {
      doc.setFillColor(...ZEBRA);
      doc.rect(MARGIN, y, contentRight - MARGIN, rowH, 'F');
    }
    zebra = !zebra;

    // Kästchen
    doc.setDrawColor(...TEXT);
    doc.setLineWidth(0.35);
    doc.rect(MARGIN + 1 + indent, y + (MIN_ROW - BOX) / 2, BOX, BOX);

    // Text
    setColor(TEXT);
    doc.text(lines, textX0 + indent, y + 4.5);

    // Visum-Feld
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.25);
    doc.line(contentRight - VISUM_WIDTH, y + rowH - 1.6, contentRight, y + rowH - 1.6);

    y += rowH;
    // feine Trennlinie, ausser vor einer Überschrift
    const next = nodes[index + 1];
    if (next && !next.item.is_section) {
      doc.setDrawColor(232, 235, 231);
      doc.setLineWidth(0.15);
      doc.line(MARGIN, y, contentRight, y);
    }
  });

  // ---------- Abschluss ----------
  if (y + 26 > bottomLimit) newPage(false);
  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  setColor(MUTED);
  doc.text('BEMERKUNGEN', MARGIN, y);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, y + 7, contentRight, y + 7);
  doc.line(MARGIN, y + 14, contentRight, y + 14);
  doc.text('KONTROLLIERT (NAME / UNTERSCHRIFT)', MARGIN, y + 22);
  doc.line(MARGIN + 60, y + 22, contentRight, y + 22);

  // ---------- Fusszeile auf allen Seiten ----------
  const pages = doc.getNumberOfPages();
  const created = new Date().toLocaleDateString('de-CH');
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    setColor(MUTED);
    doc.text(`Bulldozers Trainer Manager  •  ${title}  •  Stand ${created}`, MARGIN, pageHeight - 8, {
      maxWidth: contentRight - MARGIN - 25,
    });
    doc.text(`Seite ${p} / ${pages}`, contentRight, pageHeight - 8, { align: 'right' });
  }

  const fileName = `Checkliste_${title.replace(/[^A-Za-z0-9äöüÄÖÜ_-]+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`;
  doc.save(fileName);
}
