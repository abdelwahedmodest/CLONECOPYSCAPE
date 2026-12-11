document.addEventListener("DOMContentLoaded", async () => {
  const user = await CopyscapeUI.initChrome("default");
  if (!user) {
    document.getElementById("acc-gate").classList.remove("hidden");
    return;
  }

  document.getElementById("acc-view").classList.remove("hidden");
  function renderUser(u) {
    document.getElementById("acc-credits").textContent = `$${Number(u.creditsUsd).toFixed(2)}`;
    document.getElementById("acc-username").textContent = u.username;
    document.getElementById("acc-apikey").textContent = u.apiKey;
    document.getElementById("acc-limit").value = u.spendLimitUsd;
  }
  renderUser(user);

  document.querySelectorAll(".topup-btn").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const res = await CopyscapeUI.apiFetch("/api/web/account/topup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: Number(btn.dataset.amt) }),
      });
      user.creditsUsd = res.creditsUsd;
      renderUser(user);
      await CopyscapeUI.initChrome("default");
    })
  );

  document.getElementById("acc-save-limit").addEventListener("click", async () => {
    const res = await CopyscapeUI.apiFetch("/api/web/account/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spendLimitUsd: Number(document.getElementById("acc-limit").value) }),
    });
    renderUser(res.user);
  });

  document.getElementById("acc-regen-key").addEventListener("click", async () => {
    const res = await CopyscapeUI.apiFetch("/api/web/account/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ regenerateApiKey: true }),
    });
    renderUser(res.user);
  });

  const hist = await CopyscapeUI.apiFetch("/api/web/account/history");
  const histEl = document.getElementById("acc-history");
  if (!hist.length) {
    histEl.innerHTML = `<p style="color:var(--cs-text-muted);">No searches recorded yet.</p>`;
  } else {
    histEl.innerHTML = `
      <table class="cs-table">
        <thead><tr><th>Date</th><th>Operation</th><th>Query</th><th>Words</th><th>Cost</th><th>Results</th></tr></thead>
        <tbody>
          ${hist
            .map(
              (r) => `<tr>
                <td>${CopyscapeUI.formatDateGMT(r.createdAt)}</td>
                <td><code>${CopyscapeUI.escapeHtml(r.operation)}</code></td>
                <td>${CopyscapeUI.escapeHtml(r.query)}</td>
                <td>${r.wordCount}</td>
                <td>$${Number(r.costUsd).toFixed(2)}</td>
                <td>${
                  r.operation === "aicheck"
                    ? `AI Score: ${r.aiScore}`
                    : `<a href="/search.php?id=${r.id}">${r.totalMatches} matches</a>`
                }</td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }
});
