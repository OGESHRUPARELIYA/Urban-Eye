/**
 * videoThumbnail — grabs a single frame from a video File and returns it
 * as a JPEG data URL, for use as a lightweight upload preview (e.g. the
 * lane-feed thumbnails in UploadFeedsModal). Runs entirely client-side
 * using an off-screen <video> + <canvas>; nothing is uploaded.
 */
export function generateVideoThumbnail(file, { seekTo = 0.3, maxWidth = 160 } = {}) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = url;

    const cleanup = () => {
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
      video.load();
    };

    const fail = (err) => {
      cleanup();
      reject(err);
    };

    video.onloadedmetadata = () => {
      // Clamp the seek time to something safely inside the clip.
      const target = Math.min(Math.max(seekTo, 0), Math.max(video.duration - 0.1, 0));
      video.currentTime = target;
    };

    video.onseeked = () => {
      try {
        const scale = maxWidth / (video.videoWidth || maxWidth);
        const w = Math.round((video.videoWidth || maxWidth) * Math.min(scale, 1));
        const h = Math.round((video.videoHeight || maxWidth) * Math.min(scale, 1));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(video, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
        cleanup();
        resolve(dataUrl);
      } catch (err) {
        fail(err);
      }
    };

    video.onerror = () => fail(new Error('Could not read video for thumbnail'));
  });
}
