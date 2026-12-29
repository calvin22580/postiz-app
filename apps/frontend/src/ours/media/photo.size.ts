// OURS: how photos are shrunk in the browser before they are uploaded. Upstream
// keeps at most 1000 x 1000 pixels at full quality, which makes a tall photo or a
// ready-made 1080 x 1350 graphic smaller than Instagram shows it, in a file about
// five times heavier than it needs to be. 1080 wide is the size Instagram shows,
// 1920 tall is a full story, and TikTok takes up to 1080 on the shorter side.
// Upstream's converting of heavy PNGs is off (convertSize): it looks at the file
// that was picked, not at the one that is saved. lightPhoto does it instead.
export const photoSize = { maxWidth: 1080, maxHeight: 1920, quality: 0.9, convertSize: Infinity };

// Instagram takes no WebP, which is what pictures saved from a website often
// are, so one of any size becomes a JPEG, on white where it was see-through.
// The compressor reads its options as it starts on a picture.
export const withoutWebp = <T>(compressor: { opts: any }, picture: Blob, compress: () => T): T => {
  const { opts } = compressor;
  if (picture.type === 'image/webp') compressor.opts = { ...opts, convertSize: 0 };
  try {
    return compress();
  } finally {
    compressor.opts = opts;
  }
};

// Facebook refuses photos over 4 MB, and a PNG keeps its weight whatever the
// quality. One with few colours even grows when it is shrunk.
const heavy = 3_500_000;

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The photo could not be saved'))), type, photoSize.quality)
  );

// Takes a photo that has been shrunk. One that is still too heavy becomes a JPEG,
// or, when parts of it are see-through, a smaller picture that stays see-through.
const lightPhoto = async (photo: Blob & { name?: string }) => {
  if (photo.size <= heavy || photo.type === 'image/jpeg') return photo;

  const image = await createImageBitmap(photo);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const draw = (scale: number) => {
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  };

  draw(1);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let seeThrough = false;
  for (let alpha = 3; alpha < data.length && !seeThrough; alpha += 4) seeThrough = data[alpha] < 255;

  let light = seeThrough ? photo : await toBlob(canvas, 'image/jpeg');
  for (let scale = 1; light.size > heavy; ) {
    scale *= Math.sqrt(heavy / light.size) * 0.95;
    draw(scale);
    light = await toBlob(canvas, light.type);
  }
  image.close();

  const name = (photo.name || 'photo').replace(/\.\w+$/, '');
  return new File([light], `${name}.${light.type.split('/')[1].replace('jpeg', 'jpg')}`, { type: light.type });
};

// A WebP can hold a moving picture, and shrinking keeps only its first frame, so
// one that is light enough is left alone.
const moves = async (photo: Blob) => {
  const start = new Uint8Array(await photo.slice(0, 21).arrayBuffer());
  return String.fromCharCode(...start.slice(8, 16)) === 'WEBPVP8X' && (start[20] & 2) > 0;
};

export const shrinkPhoto = async (photo: Blob, shrink: (photo: Blob) => Promise<Blob>) => {
  if (photo.size <= heavy && (await moves(photo))) return photo;
  const small = await shrink(photo);
  // An old browser, or a phone short of memory: the lighter of the two is uploaded.
  return lightPhoto(small).catch(() => (small.size < photo.size ? small : photo));
};
