window.CopyscapeUI = (() => {
  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      ...options,
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function calcPricing(wordCount) {
    const w = Math.max(0, Number(wordCount) || 0);
    if (w === 0) return 0;
    const extra = w > 200 ? Math.ceil((w - 200) / 100) : 0;
    return Math.round((0.03 + extra * 0.01) * 100) / 100;
  }

  function countWords(text) {
    return String(text || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
  }

  function formatDateGMT(iso) {
    const d = iso ? new Date(iso) : new Date();
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "GMT",
      timeZoneName: "short",
    });
  }

  function renderHeader(user, mode = "default") {
    const header = document.getElementById("cs-header");
    if (!header) return;

    const authSection = user
      ? `
        <div class="cs-nav-item">
          <a class="cs-nav-link" href="/premium.php">Premium</a>
        </div>
        <div class="cs-nav-item">
          <a class="cs-nav-link" href="/account.php">My Account ($${Number(user.creditsUsd || 0).toFixed(2)})</a>
          <div class="cs-nav-dropdown">
            <a href="/account.php">Dashboard &amp; Credits</a>
            <a href="/premium.php">Copyscape Premium</a>
            <a href="/copysentry.php">Copysentry Alerts</a>
            <a href="/api-guide.php">API Credentials</a>
            <a href="#" id="cs-logout-btn">Log out (${escapeHtml(user.username)})</a>
          </div>
        </div>
      `
      : `
        <div class="cs-nav-item">
          <a class="cs-btn cs-btn-primary cs-btn-sm" href="/signup.php">Sign Up</a>
          <div class="cs-nav-dropdown">
            <a href="/signup.php?product=premium">Copyscape Premium</a>
            <a href="/signup.php?product=copysentry">Copysentry</a>
          </div>
        </div>
        <div class="cs-nav-item">
          <a class="cs-nav-link" href="/login.php">Log In</a>
        </div>
      `;

    header.innerHTML = `
      <div class="cs-header-inner">
        <a class="cs-brand" href="/">
          <svg width="30" height="30" viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <path d="M18 3L31 8V17.5C31 25.2 25.4 31.3 18 33.5C10.6 31.3 5 25.2 5 17.5V8L18 3Z" fill="#1e3a5f"/>
            <path d="M18 6.5L27.5 10.2V17.3C27.5 23.1 23.3 27.8 18 29.7C12.7 27.8 8.5 23.1 8.5 17.3V10.2L18 6.5Z" fill="#dbeafe"/>
            <path d="M13 18L16.5 21.5L23.5 14" stroke="#0d5bb5" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span class="cs-brand-wordmark">COPYSCAPE</span>
          ${mode === "home" ? `<span class="cs-brand-sub">Plagiarism Checker</span>` : ""}
        </a>
        <nav class="cs-nav" aria-label="Main navigation">
          <div class="cs-nav-item">
            <a class="cs-nav-link" href="/about.php">About</a>
            <div class="cs-nav-dropdown">
              <a href="/about.php#about">About Copyscape</a>
              <a href="/about.php#press">Press</a>
              <a href="/about.php#testimonials">Testimonials</a>
              <a href="/about.php#terms">Terms of Use</a>
            </div>
          </div>
          <div class="cs-nav-item">
            <a class="cs-nav-link" href="/products.php">Products</a>
            <div class="cs-nav-dropdown">
              <a href="/products.php">Our Products</a>
              <a href="/premium.php">Copyscape Premium</a>
              <a href="/api-guide.php">Copyscape API</a>
              <a href="/products.php#enterprise">Copyscape Enterprise</a>
              <a href="/copysentry.php">Copysentry</a>
              <a href="/compare.php">Free Comparison Tool</a>
              <a href="/banners.php">Free Plagiarism Banners</a>
            </div>
          </div>
          <div class="cs-nav-item">
            <a class="cs-nav-link" href="/plagiarism.php">Plagiarism</a>
            <div class="cs-nav-dropdown">
              <a href="/plagiarism.php#about">About Plagiarism</a>
              <a href="/plagiarism.php#ai">Plagiarism and Generative AI</a>
              <a href="/plagiarism.php#preventing">Preventing Plagiarism</a>
              <a href="/plagiarism.php#responding">Responding to Plagiarism</a>
              <a href="/plagiarism.php#resources">Online Resources</a>
            </div>
          </div>
          <div class="cs-nav-item">
            <a class="cs-nav-link" href="/help.php">Help</a>
            <div class="cs-nav-dropdown">
              <a href="/faqs.php">FAQs</a>
              <a href="/contact.php">Contact Us</a>
            </div>
          </div>
          ${authSection}
        </nav>
      </div>
    `;

    const logoutBtn = document.getElementById("cs-logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        await apiFetch("/api/web/auth/logout", { method: "POST" });
        window.location.href = "/";
      });
    }
  }

  function renderFooter() {
    const footer = document.getElementById("cs-footer");
    if (!footer) return;
    footer.innerHTML = `
      <div class="container cs-footer-inner">
        <div>
          Copyscape &copy; 2026 Indigo Stream Technologies, providers of
          <a href="/about.php#giga">Giga Alert</a> and
          <a href="/about.php#siteliner">Siteliner</a>. All rights reserved.
        </div>
        <div class="cs-footer-links">
          <a href="/about.php#giga">Giga Alert</a>
          <a href="/about.php#siteliner">Siteliner</a>
          <a href="/about.php#terms">Terms of Use</a>
          <a href="/api-guide.php">API Guide</a>
          <a href="/faqs.php">FAQs</a>
        </div>
      </div>
    `;
  }

  async function initChrome(mode = "default") {
    let user = null;
    try {
      const data = await apiFetch("/api/web/auth/me");
      user = data.user;
    } catch {
      user = null;
    }
    renderHeader(user, mode);
    renderFooter();
    return user;
  }

  return {
    apiFetch,
    escapeHtml,
    calcPricing,
    countWords,
    formatDateGMT,
    initChrome,
  };
})();
