// OURS: how photos are shrunk in the browser before they are uploaded. Upstream
// keeps at most 1000 x 1000 pixels at full quality, which makes a tall photo or a
// ready-made 1080 x 1350 graphic smaller than Instagram shows it, in a file about
// five times heavier than it needs to be. 1080 wide is the size Instagram shows,
// 1920 tall is a full story, and TikTok takes up to 1080 on the shorter side.
// A PNG keeps its weight whatever the quality, and Facebook refuses photos over
// 4 MB, so a heavy one is turned into a JPEG.
export const photoSize = { maxWidth: 1080, maxHeight: 1920, quality: 0.9, convertSize: 3_500_000 };
