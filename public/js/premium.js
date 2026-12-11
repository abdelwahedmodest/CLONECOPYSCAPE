document.addEventListener("DOMContentLoaded", async () => {
  const user = await CopyscapeUI.initChrome("default");
  const balancePill = document.getElementById("premium-balance-pill");
  const authGate = document.getElementById("premium-auth-gate");

  function updateBalancePill(u) {
    if (!u) {
      balancePill.innerHTML = `<a href="/login.php" class="cs-btn cs-btn-primary cs-btn-sm">Log in to Access</a>`;
      authGate.classList.remove("hidden");
    } else {
      balancePill.innerHTML = `
        <div style="font-size:12.5px;color:var(--cs-text-light);">Account: <strong>${CopyscapeUI.escapeHtml(u.username)}</strong></div>
        <div style="font-size:17px;font-weight:700;color:var(--cs-navy);">Credits: $${Number(u.creditsUsd).toFixed(2)}</div>
      `;
    }
  }
  updateBalancePill(user);

  // Tab switching
  const tabBtns = document.querySelectorAll("#premium-tabs .cs-tab-btn");
  function activateTab(tabName) {
    tabBtns.forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    ["scan", "aicheck", "batch", "private", "exclusions", "cases", "team"].forEach((t) => {
      document.getElementById(`tab-${t}`).classList.toggle("hidden", t !== tabName);
    });
    if (user) {
      if (tabName === "batch") loadBatchJobs();
      if (tabName === "private") loadPrivateIndex();
      if (tabName === "exclusions") loadExclusions();
      if (tabName === "cases") loadCases();
      if (tabName === "team") loadTeam();
    }
  }
  tabBtns.forEach((btn) => btn.addEventListener("click", () => activateTab(btn.dataset.tab)));
  if (window.location.hash === "#aicheck") activateTab("aicheck");

  // Live pricing estimator
  const psText = document.getElementById("ps-text");
  const psOp = document.getElementById("ps-operation");
  const psEstimate = document.getElementById("ps-estimate");
  function updateEstimate() {
    const wc = CopyscapeUI.countWords(psText.value);
    const mult = psOp.value === "cpsearch" ? 2 : 1;
    const cost = (CopyscapeUI.calcPricing(wc) * mult).toFixed(2);
    psEstimate.textContent = `${wc} words • Estimated cost: $${cost}`;
  }
  psText.addEventListener("input", updateEstimate);
  psOp.addEventListener("change", updateEstimate);

  // Single Scan
  document.getElementById("premium-scan-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fb = document.getElementById("ps-feedback");
    const btn = document.getElementById("ps-submit-btn");
    fb.innerHTML = "";
    btn.disabled = true;
    btn.innerHTML = '<span class="cs-spinner"></span> Scanning...';

    try {
      const fd = new FormData();
      fd.append("operation", psOp.value);
      fd.append("excludeDomains", document.getElementById("ps-exclude").value.trim());
      const fileEl = document.getElementById("ps-file");
      if (fileEl.files.length > 0) {
        fd.append("file", fileEl.files[0]);
      } else if (document.getElementById("ps-url").value.trim()) {
        fd.append("url", document.getElementById("ps-url").value.trim());
      } else {
        fd.append("text", psText.value.trim());
      }

      const res = await fetch("/api/web/premium/scan", {
        method: "POST",
        credentials: "same-origin",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Scan failed");
      window.location.href = `/search.php?id=${encodeURIComponent(data.reportId)}`;
    } catch (err) {
      fb.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "Run Premium Search";
    }
  });

  // AI Check
  document.getElementById("ai-check-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const box = document.getElementById("ai-result-box");
    const btn = document.getElementById("ai-submit-btn");
    const text = document.getElementById("ai-text").value.trim();
    if (!text) return;

    btn.disabled = true;
    btn.innerHTML = '<span class="cs-spinner"></span> Analyzing...';
    try {
      const res = await CopyscapeUI.apiFetch("/api/web/premium/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "aicheck", text }),
      });
      if (user) {
        user.creditsUsd = res.creditsRemaining;
        updateBalancePill(user);
      }
      const pct = Math.round(res.aiscore * 100);
      const badgeCls = pct >= 65 ? "cs-badge-amber" : "cs-badge-green";
      box.innerHTML = `
        <div class="cs-status-banner">
          <strong>Global AI Score: ${res.aiscore} (${pct}% likelihood of AI generation)</strong>
          <p>${res.wordCount} words analyzed &bull; Cost: $${Number(res.costUsd).toFixed(2)}</p>
        </div>
        <table class="cs-table">
          <thead><tr><th>Segment</th><th style="width:120px;">AI Score</th></tr></thead>
          <tbody>
            ${res.segments
              .map(
                (s) => `<tr>
                  <td>${CopyscapeUI.escapeHtml(s.text)}</td>
                  <td><span class="cs-badge ${s.aiscore >= 0.65 ? "cs-badge-amber" : "cs-badge-green"}">${s.aiscore} (${Math.round(s.aiscore * 100)}%)</span></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
    } catch (err) {
      box.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "Analyze AI Score";
    }
  });

  // Batch Search
  async function loadBatchJobs() {
    const listEl = document.getElementById("batch-jobs-list");
    try {
      const jobs = await CopyscapeUI.apiFetch("/api/web/premium/batch");
      if (!jobs.length) {
        listEl.innerHTML = `<p style="color:var(--cs-text-muted);font-size:13.5px;">No batch jobs yet.</p>`;
        return;
      }
      listEl.innerHTML = `
        <table class="cs-table">
          <thead><tr><th>Job ID</th><th>Status</th><th>Progress</th><th>Cost</th><th>Items</th></tr></thead>
          <tbody>
            ${jobs
              .map(
                (j) => `<tr>
                  <td><code>${j.id}</code></td>
                  <td><span class="cs-badge ${j.status === "completed" ? "cs-badge-green" : "cs-badge-blue"}">${j.status}</span></td>
                  <td>${j.processedItems} / ${j.totalItems}</td>
                  <td>$${Number(j.totalCostUsd || 0).toFixed(2)}</td>
                  <td>
                    ${(j.items || [])
                      .map((it) =>
                        it.reportId
                          ? `<a href="/search.php?id=${it.reportId}">${CopyscapeUI.escapeHtml(it.url)} (${it.matchesCount} matches)</a>`
                          : `${CopyscapeUI.escapeHtml(it.url)} (${CopyscapeUI.escapeHtml(it.error || it.status)})`
                      )
                      .join("<br>")}
                  </td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      if (jobs.some((j) => j.status === "queued" || j.status === "running")) {
        setTimeout(loadBatchJobs, 1200);
      }
    } catch (err) {
      listEl.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    }
  }

  document.getElementById("batch-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fb = document.getElementById("batch-feedback");
    fb.innerHTML = "";
    try {
      const res = await CopyscapeUI.apiFetch("/api/web/premium/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceType: document.getElementById("batch-type").value,
          rawInput: document.getElementById("batch-input").value,
        }),
      });
      fb.innerHTML = `<div class="cs-alert cs-alert-success">Batch job <code>${res.jobId}</code> queued (${res.totalItems} pages).</div>`;
      loadBatchJobs();
    } catch (err) {
      fb.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    }
  });

  // Private Index
  async function loadPrivateIndex() {
    const listEl = document.getElementById("private-list");
    try {
      const docs = await CopyscapeUI.apiFetch("/api/web/premium/private-index");
      if (!docs.length) {
        listEl.innerHTML = `<p style="color:var(--cs-text-muted);">No documents in your Private Index.</p>`;
        return;
      }
      listEl.innerHTML = `
        <table class="cs-table">
          <thead><tr><th>Handle</th><th>Title</th><th>Words</th><th>External ID</th><th></th></tr></thead>
          <tbody>
            ${docs
              .map(
                (d) => `<tr>
                  <td><code>${CopyscapeUI.escapeHtml(d.handle)}</code></td>
                  <td>${CopyscapeUI.escapeHtml(d.title)}</td>
                  <td>${d.wordCount}</td>
                  <td>${CopyscapeUI.escapeHtml(d.externalId || "-")}</td>
                  <td><button class="cs-btn cs-btn-secondary cs-btn-sm priv-del" data-id="${d.id}">Remove</button></td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      document.querySelectorAll(".priv-del").forEach((b) =>
        b.addEventListener("click", async () => {
          await CopyscapeUI.apiFetch(`/api/web/premium/private-index/${b.dataset.id}`, { method: "DELETE" });
          loadPrivateIndex();
        })
      );
    } catch (err) {
      listEl.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    }
  }

  document.getElementById("private-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await CopyscapeUI.apiFetch("/api/web/premium/private-index", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: document.getElementById("priv-title").value,
        externalId: document.getElementById("priv-ext-id").value,
        content: document.getElementById("priv-content").value,
      }),
    });
    e.target.reset();
    loadPrivateIndex();
  });

  // Exclusions
  async function loadExclusions() {
    const el = document.getElementById("excl-list");
    const data = await CopyscapeUI.apiFetch("/api/web/premium/exclusions");
    if (!data.domains.length) {
      el.innerHTML = `<p style="color:var(--cs-text-muted);">No domains excluded yet.</p>`;
      return;
    }
    el.innerHTML = data.domains
      .map(
        (d) => `<span class="cs-badge cs-badge-blue" style="margin-right:8px;padding:6px 12px;">
          ${CopyscapeUI.escapeHtml(d)}
          <a href="#" class="excl-del" data-domain="${CopyscapeUI.escapeHtml(d)}" style="margin-left:8px;color:#1e3a5f;">&times;</a>
        </span>`
      )
      .join("");
    document.querySelectorAll(".excl-del").forEach((a) =>
      a.addEventListener("click", async (ev) => {
        ev.preventDefault();
        await CopyscapeUI.apiFetch(`/api/web/premium/exclusions/${encodeURIComponent(a.dataset.domain)}`, {
          method: "DELETE",
        });
        loadExclusions();
      })
    );
  }

  document.getElementById("excl-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await CopyscapeUI.apiFetch("/api/web/premium/exclusions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domain: document.getElementById("excl-domain").value }),
    });
    e.target.reset();
    loadExclusions();
  });

  // Cases
  async function loadCases() {
    const el = document.getElementById("cases-list");
    const rows = await CopyscapeUI.apiFetch("/api/web/premium/cases");
    if (!rows.length) {
      el.innerHTML = `<p style="color:var(--cs-text-muted);">No infringement cases tracked yet.</p>`;
      return;
    }
    el.innerHTML = `
      <table class="cs-table">
        <thead><tr><th>Source</th><th>Infringing URL</th><th>Match</th><th>Status</th><th>Notes</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (c) => `<tr>
                <td>${CopyscapeUI.escapeHtml(c.sourceUrl)}</td>
                <td>${CopyscapeUI.escapeHtml(c.infringingUrl)}</td>
                <td>${c.wordsMatched}w (${c.percentMatched}%)</td>
                <td>
                  <select class="cs-select case-status" data-id="${c.id}" style="padding:4px 8px;">
                    ${["open", "contacted", "dmca_sent", "resolved", "ignored"]
                      .map((st) => `<option value="${st}" ${c.status === st ? "selected" : ""}>${st}</option>`)
                      .join("")}
                  </select>
                </td>
                <td>${CopyscapeUI.escapeHtml(c.notes)}</td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
    document.querySelectorAll(".case-status").forEach((sel) =>
      sel.addEventListener("change", async () => {
        await CopyscapeUI.apiFetch(`/api/web/premium/cases/${sel.dataset.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: sel.value }),
        });
      })
    );
  }

  document.getElementById("case-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    await CopyscapeUI.apiFetch("/api/web/premium/cases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceUrl: document.getElementById("case-source").value,
        infringingUrl: document.getElementById("case-infringing").value,
        notes: document.getElementById("case-notes").value,
      }),
    });
    e.target.reset();
    loadCases();
  });

  // Team Management
  async function loadTeam() {
    const el = document.getElementById("team-list");
    const rows = await CopyscapeUI.apiFetch("/api/web/premium/team");
    if (!rows.length) {
      el.innerHTML = `<p style="color:var(--cs-text-muted);">No collaborator accounts linked.</p>`;
      return;
    }
    el.innerHTML = `
      <table class="cs-table">
        <thead><tr><th>Username</th><th>Email</th><th>Role</th><th>Credits</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (m) => `<tr>
                <td><strong>${CopyscapeUI.escapeHtml(m.username)}</strong></td>
                <td>${CopyscapeUI.escapeHtml(m.email)}</td>
                <td>${CopyscapeUI.escapeHtml(m.role)}</td>
                <td>$${Number(m.creditsUsd).toFixed(2)}</td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  document.getElementById("team-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const res = await CopyscapeUI.apiFetch("/api/web/premium/team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: document.getElementById("tm-user").value,
        email: document.getElementById("tm-email").value,
        password: document.getElementById("tm-pass").value,
        initialCredits: document.getElementById("tm-credits").value,
      }),
    });
    if (user) {
      user.creditsUsd = res.ownerCreditsRemaining;
      updateBalancePill(user);
    }
    e.target.reset();
    loadTeam();
  });
});
