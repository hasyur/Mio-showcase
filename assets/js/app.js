(() => {
  "use strict";
  const BILIBILI_URL = "";
  const video = document.getElementById("demo-video");
  const play = document.getElementById("demo-play");
  const videoStatus = document.getElementById("video-status");

  const mediaUnavailable = () => {
    videoStatus.hidden = false;
    video.hidden = true;
    play.hidden = false;
  };

  video.addEventListener("error", mediaUnavailable);
  play.addEventListener("click", () => {
    play.hidden = true;
    videoStatus.hidden = true;
    video.hidden = false;
    video.focus();
    video.play().catch(mediaUnavailable);
  });

  if (BILIBILI_URL) {
    const link = document.getElementById("bilibili-link");
    link.href = BILIBILI_URL;
    link.hidden = false;
  }

  const dialog = document.getElementById("diagram-viewer");
  const diagramImage = document.getElementById("diagram-image");
  const scale = document.getElementById("diagram-scale");
  const scroll = dialog.querySelector(".dialog-scroll");

  const setNative = (native) => {
    scroll.classList.toggle("is-native", native);
    scale.setAttribute("aria-pressed", String(native));
    scale.textContent = native ? "适合窗口" : "原始尺寸";
  };

  let opener;
  document.querySelectorAll(".diagram-link").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || typeof dialog.showModal !== "function") return;
      event.preventDefault();
      opener = link;
      diagramImage.src = link.href;
      diagramImage.alt = link.querySelector("img")?.alt || "";
      setNative(window.innerWidth <= 720);
      dialog.showModal();
      scroll.scrollTop = 0;
      scroll.scrollLeft = 0;
    });
  });

  scale.addEventListener("click", () => setNative(!scroll.classList.contains("is-native")));
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => opener?.focus());
})();
