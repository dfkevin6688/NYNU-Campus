(function () {
  "use strict";

  window.readDeviceQr = function (img) {
    if (typeof window.jsQR !== "function") return null;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", {willReadFrequently: true});
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!ctx || !width || !height) return null;

    function read(maxEdge, {inset = 0, stretchX = 1, stretchY = 1, greenOnly = false} = {}) {
      const left = Math.floor(width * inset);
      const top = Math.floor(height * inset);
      const cropWidth = width - 2 * left;
      const cropHeight = height - 2 * top;
      const scaledWidth = cropWidth * stretchX;
      const scaledHeight = cropHeight * stretchY;
      const scale = Math.min(1, maxEdge / Math.max(scaledWidth, scaledHeight));
      canvas.width = Math.max(1, Math.round(scaledWidth * scale));
      canvas.height = Math.max(1, Math.round(scaledHeight * scale));
      ctx.drawImage(img, left, top, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (greenOnly) {
        const colors = pixels.data;
        for (let offset = 0; offset < colors.length; offset += 4) {
          colors[offset] = colors[offset + 2] = colors[offset + 1];
        }
      }
      return window.jsQR(pixels.data, pixels.width, pixels.height)?.data;
    }

    // Preserve fine details, recover contrast on blue LCDs, and retry with
    // expansion along each axis when the code is foreshortened.
    return read(1200)
      || read(1800, {inset: 0.30})
      || read(2560)
      || read(1700, {greenOnly: true})
      || read(1700, {stretchX: 1.65})
      || read(1700, {stretchY: 1.65});
  };
})();
