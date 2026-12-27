/**
 * Procedural high-resolution sample assets rendered on canvas
 * so every studio works immediately out of the box without external URLs.
 */

export function generateSampleIdCardFront(holderName = 'R. SHARMA', idNo = 'PF-2026-0482'): string {
  const w = 1011; // 85.6mm @ 300 DPI
  const h = 638;  // 53.98mm @ 300 DPI
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base white card
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  // Top header gradient band
  const grad = ctx.createLinearGradient(0, 0, w, 175);
  grad.addColorStop(0, '#0F172A');
  grad.addColorStop(0.6, '#1E3A8A');
  grad.addColorStop(1, '#2563EB');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, 165);

  // Subtle decorative curve
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(w - 80, 140, 210, 0, Math.PI * 2);
  ctx.fill();

  // Brand emblem
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.roundRect(44, 42, 74, 74, 14);
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 40px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PF', 81, 81);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 34px Inter, Arial, sans-serif';
  ctx.fillText('PRINTFLOW CORPORATION', 142, 66);
  ctx.fillStyle = '#BFDBFE';
  ctx.font = '600 18px Inter, Arial, sans-serif';
  ctx.fillText('AUTHORIZED EMPLOYEE IDENTITY CARD', 142, 102);

  // Photo box
  ctx.fillStyle = '#DBEAFE';
  ctx.strokeStyle = '#1E40AF';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(50, 206, 232, 290, 14);
  ctx.fill();
  ctx.stroke();

  // Stylized portrait silhouette
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(52, 208, 228, 286, 12);
  ctx.clip();
  ctx.fillStyle = '#1D4ED8';
  ctx.beginPath();
  ctx.arc(166, 315, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(166, 480, 104, 110, 0, 0, Math.PI * 2);
  ctx.fill();
  // Collar highlight
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(132, 412);
  ctx.lineTo(166, 466);
  ctx.lineTo(200, 412);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Details
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 42px Inter, Arial, sans-serif';
  ctx.fillText(holderName, 326, 250);

  ctx.fillStyle = '#2563EB';
  ctx.font = 'bold 22px Inter, Arial, sans-serif';
  ctx.fillText('SENIOR OPERATIONS SPECIALIST', 326, 292);

  const fields = [
    ['EMP ID', idNo],
    ['DEPARTMENT', 'Print Production & QC'],
    ['BLOOD GROUP', 'O+ Positive'],
    ['VALID UPTO', '31 DEC 2028'],
  ];

  fields.forEach(([label, val], idx) => {
    const y = 352 + idx * 46;
    ctx.fillStyle = '#64748B';
    ctx.font = '600 17px Inter, Arial, sans-serif';
    ctx.fillText(label, 326, y);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 21px Inter, Arial, sans-serif';
    ctx.fillText(val, 495, y);
  });

  // Hologram badge
  const holo = ctx.createLinearGradient(w - 170, 210, w - 50, 310);
  holo.addColorStop(0, '#67E8F9');
  holo.addColorStop(0.5, '#C084FC');
  holo.addColorStop(1, '#FDE047');
  ctx.fillStyle = holo;
  ctx.beginPath();
  ctx.roundRect(w - 160, 212, 106, 62, 10);
  ctx.fill();
  ctx.fillStyle = 'rgba(15,23,42,0.75)';
  ctx.font = 'bold 14px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('VERIFIED', w - 107, 240);
  ctx.fillText('CR80 PVC', w - 107, 258);

  // Bottom bar
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, h - 72, w, 72);
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'left';
  ctx.font = '500 17px JetBrains Mono, monospace';
  ctx.fillText('CARD NO: 4820 • 9104 • 7731 • 2026', 50, h - 36);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#38BDF8';
  ctx.font = 'bold 18px Inter, Arial, sans-serif';
  ctx.fillText('WWW.PRINTFLOW.LOCAL', w - 50, h - 36);

  return canvas.toDataURL('image/png');
}

export function generateSampleIdCardBack(idNo = 'PF-2026-0482'): string {
  const w = 1011;
  const h = 638;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  // Magnetic stripe
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 56, w, 106);

  // Signature strip
  ctx.fillStyle = '#F1F5F9';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.fillRect(58, 200, 580, 68);
  ctx.strokeRect(58, 200, 580, 68);
  ctx.fillStyle = '#334155';
  ctx.font = 'italic 30px Georgia, serif';
  ctx.fillText('R. Sharma', 90, 244);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 16px Inter, Arial, sans-serif';
  ctx.fillText('AUTHORIZED SIGNATURE', 58, 294);

  // Terms text
  ctx.fillStyle = '#1E293B';
  ctx.font = 'bold 20px Inter, Arial, sans-serif';
  ctx.fillText('TERMS & EMERGENCY CONTACT', 58, 344);
  ctx.fillStyle = '#475569';
  ctx.font = '18px Inter, Arial, sans-serif';
  ctx.fillText('1. This PVC card remains the property of PrintFlow Corporation.', 58, 380);
  ctx.fillText('2. Must be displayed clearly while inside authorized facilities.', 58, 410);
  ctx.fillText('3. If found, please return to HR Security Desk or call +91-44-2810-4400.', 58, 440);

  // Crisp QR-style grid
  const qx = 740;
  const qy = 200;
  const qSize = 208;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.fillRect(qx - 10, qy - 10, qSize + 20, qSize + 20);
  ctx.strokeRect(qx - 10, qy - 10, qSize + 20, qSize + 20);

  const cells = 13;
  const cell = qSize / cells;
  ctx.fillStyle = '#0F172A';
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const corner =
        (r < 4 && c < 4) || (r < 4 && c >= cells - 4) || (r >= cells - 4 && c < 4);
      const pseudo = (r * 31 + c * 17 + idNo.charCodeAt(r % idNo.length)) % 3 !== 0;
      if (corner) {
        const ir = r >= cells - 4 ? r - (cells - 4) : r;
        const ic = c >= cells - 4 ? c - (cells - 4) : c;
        if (ir === 0 || ir === 3 || ic === 0 || ic === 3 || (ir >= 1 && ir <= 2 && ic >= 1 && ic <= 2 && ir === 1 && ic === 1)) {
          ctx.fillRect(qx + c * cell, qy + r * cell, cell - 1, cell - 1);
        }
      } else if (pseudo) {
        ctx.fillRect(qx + c * cell, qy + r * cell, cell - 1, cell - 1);
      }
    }
  }

  // Barcode footer
  let bx = 58;
  for (let i = 0; i < 66; i++) {
    const bw = (i * 7 + idNo.charCodeAt(i % idNo.length)) % 3 === 0 ? 6 : 3;
    ctx.fillStyle = i % 2 === 0 ? '#0F172A' : '#FFFFFF';
    ctx.fillRect(bx, 502, bw, 66);
    bx += bw + 3;
  }
  ctx.fillStyle = '#0F172A';
  ctx.font = '600 18px JetBrains Mono, monospace';
  ctx.fillText(`*${idNo}*`, 58, 594);

  // Accent bar
  ctx.fillStyle = '#2563EB';
  ctx.fillRect(0, h - 18, w, 18);

  return canvas.toDataURL('image/png');
}

export function generateSampleScannedDocument(): string {
  const w = 1100;
  const h = 1400;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Simulate wide scanner gray border so Auto Crop shows dramatic clean trimming!
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 0, w, h);

  // Subtle shadow
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(148, 128, 824, 1144);

  // Inner document sheet
  const dx = 136;
  const dy = 116;
  const dw = 824;
  const dh = 1144;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(dx, dy, dw, dh);

  // Header
  ctx.fillStyle = '#1E3A8A';
  ctx.fillRect(dx, dy, dw, 14);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 34px Inter, Arial, sans-serif';
  ctx.fillText('OFFICIAL PRINT ORDER INVOICE', dx + 56, dy + 92);

  ctx.fillStyle = '#64748B';
  ctx.font = '18px Inter, Arial, sans-serif';
  ctx.fillText('PrintFlow Pro Enterprise Print Center • Authorized Document', dx + 56, dy + 128);

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(dx + 56, dy + 162);
  ctx.lineTo(dx + dw - 56, dy + 162);
  ctx.stroke();

  // Metadata
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 18px Inter, Arial, sans-serif';
  ctx.fillText('Order ID:', dx + 56, dy + 214);
  ctx.fillText('Client:', dx + 56, dy + 250);
  ctx.fillText('Paper Spec:', dx + 450, dy + 214);
  ctx.fillText('Resolution:', dx + 450, dy + 250);

  ctx.font = '18px Inter, Arial, sans-serif';
  ctx.fillText('#INV-2026-8841', dx + 170, dy + 214);
  ctx.fillText('Metro Corporate Services', dx + 170, dy + 250);
  ctx.fillText('A4 / PVC 30mil Glossy', dx + 575, dy + 214);
  ctx.fillText('600 DPI Full Color', dx + 575, dy + 250);

  // Table header
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(dx + 56, dy + 310, dw - 112, 48);
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 17px Inter, Arial, sans-serif';
  ctx.fillText('ITEM DESCRIPTION', dx + 76, dy + 340);
  ctx.fillText('QTY', dx + 470, dy + 340);
  ctx.fillText('AMOUNT', dx + 610, dy + 340);

  const rows = [
    ['PVC Employee ID Cards (Duplex CR80)', '40', '$120.00'],
    ['A4 Auto-Fit Sheet PDF Conversion', '5', '$25.00'],
    ['Passport Photo 4×6 Glossy Prints', '12', '$36.00'],
    ['Legal Contract Scan & Grayscale Print', '18', '$27.00'],
  ];
  rows.forEach(([desc, qty, amt], i) => {
    const ry = dy + 402 + i * 62;
    ctx.fillStyle = '#334155';
    ctx.font = '18px Inter, Arial, sans-serif';
    ctx.fillText(desc, dx + 76, ry);
    ctx.fillText(qty, dx + 476, ry);
    ctx.fillText(amt, dx + 610, ry);
    ctx.strokeStyle = '#E2E8F0';
    ctx.beginPath();
    ctx.moveTo(dx + 56, ry + 22);
    ctx.lineTo(dx + dw - 56, ry + 22);
    ctx.stroke();
  });

  // Total box
  ctx.fillStyle = '#EFF6FF';
  ctx.fillRect(dx + 430, dy + 680, dw - 486, 86);
  ctx.fillStyle = '#1E3A8A';
  ctx.font = 'bold 26px Inter, Arial, sans-serif';
  ctx.fillText('TOTAL: $208.00', dx + 462, dy + 732);

  // Stamp seal
  ctx.save();
  ctx.translate(dx + 190, dy + 900);
  ctx.rotate(-0.18);
  ctx.strokeStyle = '#059669';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(-110, -40, 220, 80, 12);
  ctx.stroke();
  ctx.fillStyle = '#059669';
  ctx.font = 'bold 30px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APPROVED', 0, 2);
  ctx.restore();

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '16px Inter, Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Try Auto Crop to trim the outer gray scanner border automatically!', dx + 56, dy + dh - 56);

  return canvas.toDataURL('image/png');
}

export function generateSampleEraserPortrait(): string {
  const w = 700;
  const h = 900;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Clean solid studio green/teal background (ideal for 1-click Magic Eraser demo!)
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(0, 0, w, h);

  // Extra removable object badge (yellow circle) so user can test clicking an object to erase!
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(575, 165, 68, 0, Math.PI * 2);
  ctx.fill();

  // Floating sticker object on left
  ctx.fillStyle = '#F43F5E';
  ctx.beginPath();
  ctx.roundRect(62, 130, 120, 84, 18);
  ctx.fill();

  // Person shoulders / suit
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.ellipse(350, 840, 275, 290, 0, 0, Math.PI * 2);
  ctx.fill();

  // Shirt & tie
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(270, 580);
  ctx.lineTo(350, 770);
  ctx.lineTo(430, 580);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2563EB';
  ctx.beginPath();
  ctx.moveTo(338, 608);
  ctx.lineTo(362, 608);
  ctx.lineTo(372, 740);
  ctx.lineTo(350, 776);
  ctx.lineTo(328, 740);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillStyle = '#E0A37E';
  ctx.fillRect(306, 480, 88, 125);

  // Head
  ctx.fillStyle = '#EAC0A2';
  ctx.beginPath();
  ctx.ellipse(350, 355, 118, 148, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair
  ctx.fillStyle = '#1F2937';
  ctx.beginPath();
  ctx.ellipse(350, 252, 126, 86, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(246, 305, 24, 58, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(454, 305, 24, 58, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.ellipse(305, 348, 13, 10, 0, 0, Math.PI * 2);
  ctx.ellipse(395, 348, 13, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(308, 345, 3.5, 0, Math.PI * 2);
  ctx.arc(398, 345, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = '#1F2937';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(280, 322);
  ctx.quadraticCurveTo(305, 312, 330, 324);
  ctx.moveTo(370, 324);
  ctx.quadraticCurveTo(395, 312, 420, 322);
  ctx.stroke();

  // Subtle nose & smile
  ctx.strokeStyle = '#C98A65';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(350, 355);
  ctx.lineTo(342, 402);
  ctx.lineTo(360, 405);
  ctx.stroke();

  ctx.strokeStyle = '#B4534A';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(350, 420, 34, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();

  return canvas.toDataURL('image/png');
}
