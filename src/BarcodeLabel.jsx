import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

function computeEan13CheckDigit(digits12) {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(digits12[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

export function isValidEan13(value) {
  const cleaned = String(value || '').trim();
  if (!/^\d{13}$/.test(cleaned)) return false;
  return computeEan13CheckDigit(cleaned.slice(0, 12)) === cleaned[12];
}

export function generateEan13(productCode = '') {
  const digitsOnly = String(productCode || '').replace(/\D/g, '');
  const body8 = digitsOnly.length >= 8
    ? digitsOnly.slice(-8)
    : digitsOnly.length > 0
      ? digitsOnly.padStart(8, '0')
      : String(Math.floor(10000000 + Math.random() * 90000000));
  const base12 = `2000${body8}`;
  return `${base12}${computeEan13CheckDigit(base12)}`;
}

function renderBarcodeToSvg(svgElement, value, options = {}) {
  const cleaned = String(value || '').trim();
  if (!svgElement || !cleaned) return false;
  const format = isValidEan13(cleaned) ? 'EAN13' : 'CODE128';
  try {
    JsBarcode(svgElement, cleaned, {
      format,
      width: options.width ?? 1.8,
      height: options.height ?? 52,
      displayValue: options.displayValue ?? true,
      fontSize: options.fontSize ?? 13,
      margin: options.margin ?? 8,
      background: '#ffffff',
      lineColor: '#0f172a',
    });
    return true;
  } catch {
    try {
      JsBarcode(svgElement, cleaned, {
        format: 'CODE128',
        width: options.width ?? 1.8,
        height: options.height ?? 52,
        displayValue: options.displayValue ?? true,
        fontSize: options.fontSize ?? 13,
        margin: options.margin ?? 8,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
      return true;
    } catch {
      return false;
    }
  }
}

export function BarcodeSvg({ value, height = 52, width = 1.8, fontSize = 13, svgRef: externalRef }) {
  const internalRef = useRef(null);
  const targetRef = externalRef || internalRef;

  useEffect(() => {
    if (targetRef.current && value) {
      renderBarcodeToSvg(targetRef.current, value, { height, width, fontSize });
    }
  }, [value, height, width, fontSize, targetRef]);

  if (!String(value || '').trim()) return null;
  return <svg ref={targetRef} className="barcode-svg" aria-label={`Barcode ${value}`} />;
}

export function downloadBarcodePng(svgElement, filename = 'barcode.png') {
  if (!svgElement) return;
  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svgElement);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, img.width * scale);
    canvas.height = Math.max(1, img.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);

    const pngUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };
  img.src = url;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function printBarcodeLabels(item, count = 4) {
  const codeValue = String(item.barcode || item.code || '').trim();
  if (!codeValue) return;

  const tempSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  renderBarcodeToSvg(tempSvg, codeValue, { width: 1.55, height: 42, fontSize: 11, margin: 4 });
  const svgMarkup = new XMLSerializer().serializeToString(tempSvg);

  const formattedPrice = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(item.price || 0));

  const safeCount = Math.min(Math.max(1, Number(count) || 1), 40);
  const labelHtml = `
    <div class="label-card">
      <div class="label-store">TOKO ISTANA JAYA</div>
      <div class="label-name">${escapeHtml(item.name)}</div>
      <div class="label-price">${escapeHtml(formattedPrice)} / ${escapeHtml(item.unit || 'pcs')}</div>
      <div class="label-barcode">${svgMarkup}</div>
    </div>
  `;

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Label Barcode — ${escapeHtml(item.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 16px; color: #0f172a; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .label-card { border: 1px dashed #94a3b8; border-radius: 6px; padding: 8px 10px; text-align: center; break-inside: avoid; background: #fff; }
    .label-store { font-size: 9px; letter-spacing: 0.8px; color: #64748b; font-weight: 700; margin-bottom: 2px; }
    .label-name { font-size: 11px; font-weight: 700; line-height: 1.25; margin-bottom: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .label-price { font-size: 12px; font-weight: 800; color: #1e293b; margin-bottom: 4px; }
    .label-barcode svg { max-width: 100%; height: auto; display: block; margin: 0 auto; }
    @media print { body { margin: 6mm; } }
  </style>
</head>
<body>
  <div class="grid">${Array.from({ length: safeCount }, () => labelHtml).join('')}</div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) {
    throw new Error('Popup diblokir browser. Izinkan popup untuk mencetak label barcode.');
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
