(function () {
  window.addEventListener('focus', () => {
    document.querySelectorAll('video').forEach((video) => {
      if (video.hasAttribute('autoplay') && video.paused) video.play();
    });
  });
  window.addEventListener('blur', () => {
    document.querySelectorAll('video').forEach((video) => {
      if (video.hasAttribute('autoplay') && !video.paused) video.pause();
    });
  });
})();
