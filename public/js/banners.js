document.addEventListener("DOMContentLoaded", async () => {
  await CopyscapeUI.initChrome("default");

  const gallery = document.getElementById("banner-gallery");
  const codeBox = document.getElementById("banner-code-box");
  const codePreview = document.getElementById("banner-code-preview");
  const selectedTitle = document.getElementById("banner-selected-title");
  const copyBtn = document.getElementById("copy-banner-code");
  const copyStatus = document.getElementById("banner-copy-status");

  let allItems = [];
  let activeType = new URLSearchParams(window.location.search).get("type") || "all";

  function renderGallery() {
    const filtered =
      activeType === "all" ? allItems : allItems.filter((b) => b.type === activeType);
    gallery.innerHTML = filtered
      .map(
        (b) => `
      <div class="cs-banner-tile" data-id="${b.id}">
        <div style="min-height:95px;display:flex;align-items:center;justify-content:center;">
          <img src="/banners/img/${b.filename}" alt="Protected by Copyscape" width="${b.width}" height="${b.height}" />
        </div>
        <div class="cs-banner-meta">
          <strong>${CopyscapeUI.escapeHtml(b.family)}</strong> &bull;
          <span style="text-transform:capitalize;">${CopyscapeUI.escapeHtml(b.color)}</span><br>
          ${b.width} &times; ${b.height} px
        </div>
      </div>
    `
      )
      .join("");

    document.querySelectorAll(".cs-banner-tile").forEach((tile) => {
      tile.addEventListener("click", () => {
        const item = allItems.find((x) => x.id === tile.dataset.id);
        if (!item) return;
        const origin = window.location.origin;
        const snippet = `<a href="${origin}/"><img src="${origin}/banners/img/${item.filename}" alt="Protected by Copyscape" width="${item.width}" height="${item.height}" border="0" /></a>`;
        selectedTitle.textContent = `${item.family} — ${item.color.toUpperCase()} (${item.width}x${item.height} px)`;
        codePreview.textContent = snippet;
        copyStatus.textContent = "";
        codeBox.classList.remove("hidden");
        codeBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
  }

  document.querySelectorAll("#banner-tabs .cs-tab-btn").forEach((btn) => {
    if (btn.dataset.type === activeType) {
      document.querySelectorAll("#banner-tabs .cs-tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    }
    btn.addEventListener("click", () => {
      document.querySelectorAll("#banner-tabs .cs-tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeType = btn.dataset.type;
      renderGallery();
    });
  });

  copyBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(codePreview.textContent);
    copyStatus.textContent = "HTML embed code copied to clipboard.";
  });

  const data = await CopyscapeUI.apiFetch("/banners/catalog");
  allItems = data.items || [];
  renderGallery();
});
