document.addEventListener("DOMContentLoaded", async () => {
  await CopyscapeUI.initChrome("default");

  const mode1 = document.getElementById("cmp-mode-1");
  const mode2 = document.getElementById("cmp-mode-2");
  const url1 = document.getElementById("cmp-url-1");
  const text1 = document.getElementById("cmp-text-1");
  const url2 = document.getElementById("cmp-url-2");
  const text2 = document.getElementById("cmp-text-2");
  const formCard = document.getElementById("compare-form-card");
  const form = document.getElementById("compare-form");
  const errBox = document.getElementById("compare-error");
  const output = document.getElementById("compare-output");
  const submitBtn = document.getElementById("cmp-submit-btn");

  function syncMode(sel, urlEl, txtEl) {
    if (sel.value === "url") {
      urlEl.classList.remove("hidden");
      txtEl.classList.add("hidden");
    } else {
      urlEl.classList.add("hidden");
      txtEl.classList.remove("hidden");
    }
  }

  mode1.addEventListener("change", () => syncMode(mode1, url1, text1));
  mode2.addEventListener("change", () => syncMode(mode2, url2, text2));

  document.getElementById("cmp-demo-btn").addEventListener("click", () => {
    mode1.value = "text";
    mode2.value = "text";
    syncMode(mode1, url1, text1);
    syncMode(mode2, url2, text2);
    text1.value =
      "Content creation is an essential part of modern digital marketing strategy.\n\nHaving high-quality original content on your website is critical to attracting and retaining readers.\n\nSearch engines prioritize unique articles that provide genuine value, while heavily penalizing duplicate text across multiple domains.\n\nTo build a sustainable audience, focus on comprehensive research, authentic storytelling, and actionable insights. Regularly updating your blog or web pages keeps your audience engaged and improves overall search performance.";
    text2.value =
      "In digital marketing strategy, content creation is an essential part of engaging your target audience.\n\nHaving high-quality original content on your website is critical to attracting and retaining readers who visit your online platform.\n\nWhile duplicate text across multiple domains can harm your visibility, unique content provides lasting value.\n\nTo build a sustainable audience, focus on comprehensive research, authentic storytelling, and actionable insights rather than rushed output. Creating fresh content on your web pages keeps your audience engaged and improves performance.";
  });

  function renderComparison(data) {
    output.classList.remove("hidden");
    document.getElementById("cmp-banner").innerHTML = `
      <strong>${data.matchingWords} matching words</strong> were found (matching phrases highlighted below)
    `;
    document.getElementById("cmp-stat-1").textContent = `Item 1: ${data.item1.wordCount} words (${data.item1.percentMatched}% matched)`;
    document.getElementById("cmp-stat-2").textContent = `Item 2: ${data.item2.wordCount} words (${data.item2.percentMatched}% matched)`;

    document.getElementById("cmp-col-head-1").textContent = `Item 1 (${data.item1.wordCount} words) — ${data.item1.label}`;
    document.getElementById("cmp-col-head-2").textContent = `Item 2 (${data.item2.wordCount} words) — ${data.item2.label}`;
    document.getElementById("cmp-col-body-1").innerHTML = data.item1.html;
    document.getElementById("cmp-col-body-2").innerHTML = data.item2.html;
  }

  document.getElementById("cmp-reset-link").addEventListener("click", (e) => {
    e.preventDefault();
    formCard.classList.remove("hidden");
    output.classList.add("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // Check if opened directly from a search result's "Compare Text" button (?report=...&result=...)
  const params = new URLSearchParams(window.location.search);
  const reportId = params.get("report");
  const resultIdx = params.get("result");
  if (reportId && resultIdx) {
    formCard.classList.add("hidden");
    try {
      const cmp = await CopyscapeUI.apiFetch(
        `/api/web/reports/${encodeURIComponent(reportId)}/compare/${encodeURIComponent(resultIdx)}`
      );
      renderComparison(cmp);
    } catch (err) {
      formCard.classList.remove("hidden");
      errBox.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errBox.innerHTML = "";
    const v1 = mode1.value === "url" ? url1.value.trim() : text1.value.trim();
    const v2 = mode2.value === "url" ? url2.value.trim() : text2.value.trim();

    if (!v1 || !v2) {
      errBox.innerHTML = `<div class="cs-alert cs-alert-error">Please enter content or URLs for both Item 1 and Item 2.</div>`;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="cs-spinner"></span> Comparing...';
    try {
      const data = await CopyscapeUI.apiFetch("/api/web/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode1: mode1.value,
          val1: v1,
          mode2: mode2.value,
          val2: v2,
        }),
      });
      renderComparison(data);
      output.scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      errBox.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Compare Items";
    }
  });
});
