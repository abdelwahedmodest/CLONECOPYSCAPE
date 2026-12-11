document.addEventListener("DOMContentLoaded", async () => {
  const user = await CopyscapeUI.initChrome("default");
  if (!user) {
    document.getElementById("cs-auth-gate").classList.remove("hidden");
    return;
  }

  document.getElementById("cs-dashboard").classList.remove("hidden");
  document.getElementById("mon-email").value = user.email || "";

  async function loadMonitors() {
    const el = document.getElementById("mon-list");
    const rows = await CopyscapeUI.apiFetch("/api/web/copysentry/monitors");
    if (!rows.length) {
      el.innerHTML = `<p style="color:var(--cs-text-muted);">No monitored pages yet.</p>`;
      return;
    }
    el.innerHTML = `
      <table class="cs-table">
        <thead><tr><th>Page</th><th>Plan</th><th>Alert Email</th><th>Last Checked</th><th>Matches</th><th>Actions</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (m) => `<tr>
                <td><strong>${CopyscapeUI.escapeHtml(m.title)}</strong><br><span style="font-size:12px;color:var(--cs-green-url);">${CopyscapeUI.escapeHtml(m.url)}</span></td>
                <td><span class="cs-badge cs-badge-blue">${m.tier === "professional" ? "Daily (Pro)" : "Weekly (Standard)"}</span></td>
                <td>${CopyscapeUI.escapeHtml(m.alertEmail)}</td>
                <td>${m.lastCheckedAt ? CopyscapeUI.formatDateGMT(m.lastCheckedAt) : "Pending"}</td>
                <td>${m.lastAlertCount}</td>
                <td style="white-space:nowrap;">
                  <button class="cs-btn cs-btn-secondary cs-btn-sm mon-scan" data-id="${m.id}">Scan Now</button>
                  <button class="cs-btn cs-btn-secondary cs-btn-sm mon-del" data-id="${m.id}">Remove</button>
                </td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;

    document.querySelectorAll(".mon-scan").forEach((btn) =>
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "Scanning...";
        await CopyscapeUI.apiFetch(`/api/web/copysentry/monitors/${btn.dataset.id}/scan`, { method: "POST" });
        await loadMonitors();
        await loadAlerts();
      })
    );

    document.querySelectorAll(".mon-del").forEach((btn) =>
      btn.addEventListener("click", async () => {
        await CopyscapeUI.apiFetch(`/api/web/copysentry/monitors/${btn.dataset.id}`, { method: "DELETE" });
        loadMonitors();
      })
    );
  }

  async function loadAlerts() {
    const el = document.getElementById("alerts-list");
    const alerts = await CopyscapeUI.apiFetch("/api/web/copysentry/alerts");
    if (!alerts.length) {
      el.innerHTML = `<p style="color:var(--cs-text-muted);">No plagiarism alerts detected yet.</p>`;
      return;
    }
    el.innerHTML = alerts
      .map(
        (a) => `
      <div class="cs-result-item">
        <div class="cs-result-head">
          <div>
            <div class="cs-result-title">${CopyscapeUI.escapeHtml(a.matchedTitle)}</div>
            <div class="cs-result-metrics">${a.wordsMatched} words matched (${a.percentMatched}%) &bull; Status: <span class="cs-badge ${a.status === "unread" ? "cs-badge-amber" : "cs-badge-green"}">${a.status}</span></div>
            <div style="font-size:12.5px;color:var(--cs-text-muted);">Monitored: ${CopyscapeUI.escapeHtml(a.monitoredUrl)}</div>
            <a class="cs-result-url" href="${CopyscapeUI.escapeHtml(a.matchedUrl)}" target="_blank" rel="noopener">${CopyscapeUI.escapeHtml(a.matchedUrl)}</a>
          </div>
          <div>
            ${
              a.status === "unread"
                ? `<button class="cs-btn cs-btn-secondary cs-btn-sm alert-ack" data-id="${a.id}">Acknowledge</button>`
                : ""
            }
          </div>
        </div>
        <div class="cs-result-snippet">${a.snippetHtml}</div>
      </div>
    `
      )
      .join("");

    document.querySelectorAll(".alert-ack").forEach((btn) =>
      btn.addEventListener("click", async () => {
        await CopyscapeUI.apiFetch(`/api/web/copysentry/alerts/${btn.dataset.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "acknowledged" }),
        });
        loadAlerts();
      })
    );
  }

  document.getElementById("mon-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fb = document.getElementById("mon-feedback");
    fb.innerHTML = "";
    try {
      await CopyscapeUI.apiFetch("/api/web/copysentry/monitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: document.getElementById("mon-url").value.trim(),
          tier: document.getElementById("mon-tier").value,
          alertEmail: document.getElementById("mon-email").value.trim(),
        }),
      });
      document.getElementById("mon-url").value = "";
      fb.innerHTML = `<div class="cs-alert cs-alert-success">Monitor registered and initial scan completed.</div>`;
      await loadMonitors();
      await loadAlerts();
    } catch (err) {
      fb.innerHTML = `<div class="cs-alert cs-alert-error">${CopyscapeUI.escapeHtml(err.message)}</div>`;
    }
  });

  await loadMonitors();
  await loadAlerts();
});
