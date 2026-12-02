(function () {
  window.addEventListener('focus', () => {
    document.querySelectorAll('video').forEach((video) => {
      if (video.getAttribute('autoplay') === '1' && video.paused) video.play();
    });
  });
  window.addEventListener('blur', () => {
    document.querySelectorAll('video').forEach((video) => {
      if (video.getAttribute('autoplay') === '1' && !video.paused) video.pause();
    });
  });
})();
