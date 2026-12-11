const path = require("path");
const express = require("express");
const { initRealm, getRealm, closeRealm } = require("./src/db/realmClient");
const apiV1Router = require("./src/routes/apiV1");
const { router: webApiRouter, runCopysentryScanForMonitor } = require("./src/routes/webApi");
const { router: bannersRouter } = require("./src/routes/banners");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

const PHP_PAGE_MAP = {
  "/": "index.html",
  "/index.php": "index.html",
  "/search.php": "search.html",
  "/compare.php": "compare.html",
  "/banners.php": "banners.html",
  "/premium.php": "premium.html",
  "/copysentry.php": "copysentry.html",
  "/api-guide.php": "api-guide.html",
  "/products.php": "products.html",
  "/plagiarism.php": "plagiarism.html",
  "/about.php": "about.html",
  "/faqs.php": "help.html",
  "/contact.php": "help.html",
  "/help.php": "help.html",
  "/login.php": "login.html",
  "/signup.php": "signup.html",
  "/account.php": "account.html",
};

async function startServer() {
  await initRealm();

  const app = express();

  // Capture raw body buffer for Copyscape API Raw POST (e.g. text/plain or octet-stream)
  app.use((req, res, next) => {
    if (req.path.startsWith("/api/") && req.method === "POST") {
      const ct = (req.headers["content-type"] || "").toLowerCase();
      if (!ct.includes("application/x-www-form-urlencoded") && !ct.includes("application/json") && !ct.includes("multipart/form-data")) {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          req.rawBodyBuffer = Buffer.concat(chunks);
          next();
        });
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: "5mb" }));
  app.use(express.urlencoded({ extended: true, limit: "5mb" }));

  // Copyscape Premium REST API (/api/ and /api)
  app.use("/api/web", webApiRouter);
  app.use("/api", apiV1Router);

  // Free Plagiarism Banners endpoints
  app.use("/banners", bannersRouter);

  // PHP-style route aliases matching Copyscape URLs
  for (const [routePath, fileName] of Object.entries(PHP_PAGE_MAP)) {
    app.get(routePath, (req, res) => {
      res.sendFile(path.join(PUBLIC_DIR, fileName));
    });
  }

  // Static frontend assets
  app.use(express.static(PUBLIC_DIR));

  // Periodic Copysentry background scheduler (checks due monitors every 60s)
  const scheduler = setInterval(async () => {
    try {
      const realm = getRealm();
      const monitors = Array.from(realm.objects("CopysentryMonitor").filtered("active == true"));
      const now = Date.now();
      for (const m of monitors) {
        const intervalMs =
          m.tier === "professional" ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
        const last = m.lastCheckedAt ? m.lastCheckedAt.getTime() : 0;
        if (now - last >= intervalMs) {
          await runCopysentryScanForMonitor(m.id);
        }
      }
    } catch {
      // Keep scheduler resilient
    }
  }, 60 * 1000);
  scheduler.unref();

  const server = app.listen(PORT, () => {
    console.log(`Copyscape Clone + Realm DB running at http://localhost:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(scheduler);
    server.close(() => {
      closeRealm();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
