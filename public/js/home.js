document.addEventListener("DOMContentLoaded", async () => {
  await CopyscapeUI.initChrome("home");

  const form = document.getElementById("home-scan-form");
  const urlInput = document.getElementById("home-scan-url");
  const btn = document.getElementById("home-scan-btn");
  const feedback = document.getElementById("home-scan-feedback");
  const demoLink = document.getElementById("demo-url-link");

  if (demoLink) {
    demoLink.addEventListener("click", (e) => {
      e.preventDefault();
      urlInput.value = "https://www.myoriginalblog.com/ai-content-guide";
      urlInput.focus();
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const targetUrl = urlInput.value.trim();
    if (!targetUrl) return;

    feedback.innerHTML = "";
    btn.disabled = true;
    btn.innerHTML = '<span class="cs-spinner"></span> Scanning...';

    try {
      const res = await CopyscapeUI.apiFetch("/api/web/free-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: targetUrl }),
      });

      const params = new URLSearchParams({
        id: res.reportId,
        masked: String(res.maskedCount || 0),
        used: String(res.freeScansUsed || 1),
        max: String(res.maxFreeScans || 3),
      });
      window.location.href = `/search.php?${params.toString()}`;
    } catch (err) {
      if (err.data && err.data.quotaExceeded) {
        feedback.innerHTML = `
          <div class="cs-alert cs-alert-warning" style="text-align:left;">
            <strong>Free domain quota reached (${CopyscapeUI.escapeHtml(err.data.domain)})</strong><br>
            ${CopyscapeUI.escapeHtml(err.message)}<br><br>
            <a class="cs-btn cs-btn-primary cs-btn-sm" href="/signup.php?product=premium">Sign Up for Copyscape Premium</a>
            <a class="cs-btn cs-btn-secondary cs-btn-sm" href="/login.php" style="margin-left:8px;">Log In (Demo: demo / demo1234)</a>
          </div>
        `;
      } else {
        feedback.innerHTML = `
          <div class="cs-alert cs-alert-error" style="text-align:left;">
            ${CopyscapeUI.escapeHtml(err.message)}
          </div>
        `;
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Scan Now";
    }
  });
});
