document.addEventListener("DOMContentLoaded", async () => {
  const user = await CopyscapeUI.initChrome("default");
  const params = new URLSearchParams(window.location.search);
  const reportId = params.get("id");
  const maskedCount = Number(params.get("masked") || 0);
  const usedScans = params.get("used");
  const maxScans = params.get("max");

  const loadingEl = document.getElementById("search-loading");
  const errorEl = document.getElementById("search-error");
  const viewEl = document.getElementById("search-view");

  if (!reportId) {
    loadingEl.classList.add("hidden");
    errorEl.classList.remove("hidden");
    errorEl.innerHTML = `
      <div class="cs-alert cs-alert-warning" style="margin-top:24px;">
        No search report specified. <a href="/">Return to the search bar</a> to scan a URL.
      </div>
    `;
    return;
  }

  try {
    const report = await CopyscapeUI.apiFetch(`/api/web/reports/${encodeURIComponent(reportId)}`);
    loadingEl.classList.add("hidden");
    viewEl.classList.remove("hidden");

    const costText = report.costUsd > 0 ? `$${Number(report.costUsd).toFixed(2)}` : "Free";
    const subjectLabel =
      report.inputType === "url"
        ? `the page <a href="${CopyscapeUI.escapeHtml(report.query)}" target="_blank" rel="noopener">${CopyscapeUI.escapeHtml(report.query)}</a>`
        : "the text you submitted";

    document.getElementById("status-banner").innerHTML = `
      <strong>${report.shownMatches} ${report.shownMatches === 1 ? "result" : "results"} found</strong>
      for ${subjectLabel} (${report.wordCount} words, ${costText}) on ${CopyscapeUI.formatDateGMT(report.createdAt)}.
      <p>Click "Compare Text" next to any result below to view highlighted matches side-by-side.</p>
    `;

    document.getElementById("checked-label").innerHTML = `
      <strong>Checked ${report.inputType === "url" ? "URL" : "text"}:</strong>
      "${CopyscapeUI.escapeHtml(report.queryTitle || report.query)}" (${report.wordCount} words)
    `;

    if (maskedCount > 0 || (report.operation === "free_search" && usedScans)) {
      const notes = [];
      if (maskedCount > 0) {
        notes.push(
          `<strong>${maskedCount} additional matching results</strong> are hidden in the free version (capped at 10 results).`
        );
      }
      if (usedScans && maxScans) {
        notes.push(`Free domain quota used: ${usedScans} of ${maxScans} scans.`);
      }
      document.getElementById("quota-notice").innerHTML = `
        <div class="cs-alert cs-alert-warning">
          ${notes.join(" ")}
          <a href="/signup.php?product=premium" style="font-weight:600;margin-left:6px;">Upgrade to Copyscape Premium</a>
        </div>
      `;
    }

    document.getElementById("summary-max-score").textContent = `${report.maxPercentMatched}% maximum match`;
    document.getElementById("summary-total-sources").textContent = `${report.totalMatches} ${report.totalMatches === 1 ? "page" : "pages"}`;
    document.getElementById("summary-combined").textContent = `${report.allWordsMatched} words (${report.allPercentMatched}%)`;

    const listEl = document.getElementById("results-list");
    if (!report.results || report.results.length === 0) {
      listEl.innerHTML = `
        <div class="cs-alert cs-alert-success">
          No matching duplicate content was found in the indexed corpus for this submission.
        </div>
      `;
      return;
    }

    listEl.innerHTML = report.results
      .map((r, idx) => {
        const compareHref = `/compare.php?report=${encodeURIComponent(report.id)}&result=${idx + 1}`;
        const trackBtn =
          user && report.inputType === "url"
            ? `<button class="cs-btn cs-btn-secondary cs-btn-sm cs-track-case-btn"
                 data-source="${CopyscapeUI.escapeHtml(report.query)}"
                 data-infringing="${CopyscapeUI.escapeHtml(r.url)}"
                 data-words="${r.wordsMatched}"
                 data-pct="${r.percentMatched}"
                 style="margin-top:6px;width:100%;">Track Case</button>`
            : "";
        return `
          <article class="cs-result-item">
            <div class="cs-result-head">
              <div>
                <h2 class="cs-result-title">
                  <a href="${compareHref}">${CopyscapeUI.escapeHtml(r.title)}</a>
                </h2>
                <div class="cs-result-metrics">
                  ${r.wordsMatched} words matched (${r.percentMatched}% of text)
                </div>
                <a class="cs-result-url" href="${CopyscapeUI.escapeHtml(r.url)}" target="_blank" rel="noopener">
                  ${CopyscapeUI.escapeHtml(r.url)}
                </a>
              </div>
              <div style="flex-shrink:0;text-align:right;">
                <a class="cs-btn cs-btn-primary cs-btn-sm" href="${compareHref}">Compare Text</a>
                ${trackBtn}
              </div>
            </div>
            <div class="cs-result-snippet">${r.htmlsnippet}</div>
          </article>
        `;
      })
      .join("");

    document.querySelectorAll(".cs-track-case-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          await CopyscapeUI.apiFetch("/api/web/premium/cases", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sourceUrl: btn.dataset.source,
              infringingUrl: btn.dataset.infringing,
              wordsMatched: Number(btn.dataset.words),
              percentMatched: Number(btn.dataset.pct),
              notes: `Flagged from report ${report.id}`,
            }),
          });
          btn.textContent = "Case Tracked";
        } catch (err) {
          alert(err.message);
          btn.disabled = false;
        }
      });
    });
  } catch (err) {
    loadingEl.classList.add("hidden");
    errorEl.classList.remove("hidden");
    errorEl.innerHTML = `<div class="cs-alert cs-alert-error" style="margin-top:24px;">${CopyscapeUI.escapeHtml(err.message)}</div>`;
  }
});
