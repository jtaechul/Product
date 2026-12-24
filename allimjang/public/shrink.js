// 사진을 올리기 전에 기기에서 줄인다. 캔버스에 다시 그리므로 위치 정보 같은 부가 정보(EXIF)가 사라진다.

const MAX_SIDE = 1600;
const TARGET_BYTES = 300 * 1024;

function load(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => loadWithImg(file));
  }
  return loadWithImg(file);
}

function loadWithImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

function draw(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

const toJpeg = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

// 긴 변 1600px 이하의 JPEG으로 만들고, 300KB 이하가 될 때까지 화질과 크기를 낮춘다. 읽을 수 없는 파일이면 실패한다.
export async function shrinkImage(file) {
  const source = await load(file);
  const w = source.width || source.naturalWidth; const h = source.height || source.naturalHeight;
  if (!w || !h) throw new Error('decode');
  let scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  let best = null;
  for (let round = 0; round < 4; round++) {
    const canvas = draw(source, Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    for (let quality = 0.8; quality >= 0.29; quality -= 0.1) {
      const blob = await toJpeg(canvas, quality);
      if (!blob) throw new Error('encode');
      best = blob;
      if (blob.size <= TARGET_BYTES) return blob;
    }
    scale *= 0.7;
  }
  return best;
}
