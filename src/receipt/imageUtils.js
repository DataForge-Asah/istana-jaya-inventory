// Kompres dan putar gambar faktur sebelum dikirim ke AI backend.
// Sisi terpanjang dibatasi 2000px supaya tulisan dot-matrix tetap terbaca tanpa membengkakkan payload.

const MAX_SIZE = 1600;
const QUALITY = 0.82;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gambar tidak bisa dibuka. Coba foto ulang.'));
    img.src = src;
  });
}

function pack(dataUrl) {
  return { dataUrl, base64: dataUrl.split(',')[1], mime: 'image/jpeg' };
}

function render(img, degrees) {
  const deg = ((degrees % 360) + 360) % 360;
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_SIZE / Math.max(iw, ih));
  const sw = Math.round(iw * scale);
  const sh = Math.round(ih * scale);
  const turned = deg % 180 !== 0;

  const canvas = document.createElement('canvas');
  canvas.width = turned ? sh : sw;
  canvas.height = turned ? sw : sh;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);

  return pack(canvas.toDataURL('image/jpeg', QUALITY));
}

export async function prepareFromFile(file) {
  const url = URL.createObjectURL(file);
  try {
    return render(await loadImage(url), 0);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function prepareFromDataUrl(dataUrl) {
  return render(await loadImage(dataUrl), 0);
}

export async function rotateImage(image, degrees = 90) {
  return render(await loadImage(image.dataUrl), degrees);
}
