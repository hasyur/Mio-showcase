(() => {
  "use strict";
  const renderTracePreview = (sample) => {
    const candidates = sample?.retrieval?.candidates;
    const inputs = sample?.steps?.map((step) => step.prompt_tokens);
    const budget = sample?.budget;
    if (!Array.isArray(candidates) || inputs?.length !== 3 || !budget) return;

    const number = new Intl.NumberFormat("en-US");
    const values = {
      "trace-question": sample.turn.user_text,
      "trace-candidates": number.format(candidates.length),
      "trace-passed": number.format(candidates.filter(({ decision }) => decision === "passed").length),
      "trace-deduplicated": number.format(candidates.filter(({ injection }) => injection === "deduplicated").length),
      "trace-included": number.format(candidates.filter(({ injection }) => injection === "included").length),
      "trace-inputs": inputs.map((tokens) => number.format(tokens)).join(" → "),
      "trace-target": number.format(budget.history_soft_target_tokens),
      "trace-limit": number.format(budget.context_limit_tokens),
      "trace-retained": number.format(budget.retained_messages)
    };
    for (const [id, value] of Object.entries(values)) {
      document.getElementById(id).textContent = value;
    }
    document.getElementById("trace-preview").hidden = false;
    document.getElementById("trace-note").hidden = false;
  };
  renderTracePreview(window.MIO_TRACE_SAMPLE);

  const BILIBILI_URL = "";
  const video = document.getElementById("demo-video");
  const play = document.getElementById("demo-play");
  const videoStatus = document.getElementById("video-status");

  const mediaUnavailable = () => {
    const restoreFocus = document.activeElement === video;
    videoStatus.hidden = false;
    video.hidden = true;
    play.hidden = false;
    if (restoreFocus) play.focus();
  };

  if (typeof video.play === "function") {
    video.addEventListener("error", mediaUnavailable);
    play.addEventListener("click", () => {
      play.hidden = true;
      videoStatus.hidden = true;
      video.hidden = false;
      video.focus();
      video.play()?.catch(mediaUnavailable);
    });
    play.hidden = false;
    video.hidden = true;
  }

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
