const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const zlib = require("zlib");
require("dotenv").config();
const { scheduleExamReminderJob } = require("./jobs/examReminderJob");
const { scheduleExpiredAttemptJob } = require("./jobs/expiredAttemptJob");

// A failed background task must never take the exam server down.
process.on("unhandledRejection", (reason) => console.error("[PROCESS] unhandled rejection:", reason));
process.on("uncaughtException", (error) => console.error("[PROCESS] uncaught exception:", error));

const app = express();
const PORT = process.env.PORT || 5000;

// Needed for req.ip to resolve the real client address (from X-Forwarded-For) instead of
// the reverse proxy's own address, when deployed behind one — used by the optional IP
// capture setting on attempt start (see routes/studentExam.js).
app.set("trust proxy", true);

app.use(
    cors({
        origin: process.env.CLIENT_ORIGIN?.split(",") || "http://localhost:5173",
        credentials: true,
    })
);
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads"), { maxAge: "7d" }));

// Compress larger JSON answers (lists, reports) with gzip - much less to download on slow networks.
// Small answers (exam heartbeat, saving one answer) are left alone.
app.use((req, res, next) => {
    if (!/\bgzip\b/.test(req.headers["accept-encoding"] || "")) return next();
    const original = res.json.bind(res);
    res.json = (body) => {
        const text = JSON.stringify(body);
        if (text === undefined || text.length < 1024) return original(body);
        zlib.gzip(text, (error, buffer) => {
            if (error) return original(body);
            res.set({ "Content-Type": "application/json; charset=utf-8", "Content-Encoding": "gzip", Vary: "Accept-Encoding" });
            res.send(buffer);
        });
        return res;
    };
    next();
});

app.get("/api/health", (req, res) => {
    // `now` lets clients correct their own clock drift against the server's — the exam
    // deadline (`ends_at`) is always enforced server-side regardless, but a candidate's
    // on-screen countdown should match the deadline that's actually being enforced.
    res.json({ status: "success", message: "JCA Exam Portal API is running.", now: new Date().toISOString() });
});

app.use("/api/email/google", require("./routes/googleEmail"));
app.use("/api/admin/login", require("./routes/adminAuth"));
app.use("/api/desk/login", require("./routes/deskAuth"));
app.use("/api/files", require("./routes/files"));
app.use("/api/student/login", require("./routes/studentAuth"));
app.use("/api/public", require("./routes/publicRegistration"));
app.use("/api/admin/centres", require("./routes/centres"));
app.use("/api/admin/standards", require("./routes/standards"));
app.use("/api/admin/students", require("./routes/students"));
app.use("/api/admin/question-banks", require("./routes/questionBanks"));
app.use("/api/admin/questions", require("./routes/questions"));
app.use("/api/admin/registered-exams", require("./routes/registeredExams"));
app.use("/api/admin/registrations", require("./routes/registrations"));
app.use("/api/admin/exams", require("./routes/exams"));
app.use("/api/admin/results", require("./routes/results"));
app.use("/api/admin/hall-tickets", require("./routes/hallTickets"));
app.use("/api/admin/dashboard", require("./routes/dashboard"));
app.use("/api/admin/attendance", require("./routes/attendance"));
app.use("/api/admin/monitor", require("./routes/monitor"));
app.use("/api/admin/notifications", require("./routes/notifications"));
app.use("/api/admin/analytics", require("./routes/analytics"));
app.use("/api/admin/reappear", require("./routes/reappear"));
app.use("/api/admin/settings", require("./routes/settings"));
app.use("/api/student", require("./routes/studentExam"));

// Render runs the API and compiled React app from the same Web Service.
// Always try to serve client/dist when it exists (not only when NODE_ENV is set),
// so the root URL works even if Render's environment configuration is incomplete.
const clientDist = path.resolve(__dirname, "..", "..", "client", "dist");
const clientIndex = path.join(clientDist, "index.html");
const hasClientBuild = fs.existsSync(clientIndex);

console.log(`[WEB] React build: ${hasClientBuild ? clientDist : "NOT FOUND"}`);

function cacheHeaderFor(filePath) {
    // Built files in /assets have a hash in their name, so browsers may keep them for a long time (faster
    // page loads on the exam computers). index.html and version.json are never cached, so a new deploy
    // (and the "Update" button) shows up at once.
    if (filePath.includes(`${path.sep}assets${path.sep}`)) return "public, max-age=31536000, immutable";
    if (filePath.endsWith(".html") || filePath.endsWith("version.json")) return "no-cache, no-store, must-revalidate";
    return null;
}

// Pre-compress the built JS/CSS/HTML once, in the background, and serve the .gz copy to browsers that accept it.
function precompressBuild(dir) {
    const files = [];
    (function walk(d) {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
            const full = path.join(d, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (/\.(js|css|html|svg|json)$/.test(entry.name)) files.push(full);
        }
    })(dir);
    (async () => {
        for (const file of files) {
            try {
                const gz = `${file}.gz`;
                if (fs.existsSync(gz) && fs.statSync(gz).mtimeMs >= fs.statSync(file).mtimeMs) continue;
                await fs.promises.writeFile(gz, await new Promise((resolve, reject) => zlib.gzip(fs.readFileSync(file), { level: 9 }, (e, b) => (e ? reject(e) : resolve(b)))));
            } catch (error) {
                console.error("[WEB] could not pre-compress", file, error.message);
            }
        }
    })();
}

if (hasClientBuild) {
    try { precompressBuild(clientDist); } catch (error) { console.error("[WEB] pre-compress skipped:", error.message); }

    app.use((req, res, next) => {
        if ((req.method !== "GET" && req.method !== "HEAD") || !/\bgzip\b/.test(req.headers["accept-encoding"] || "")) return next();
        if (!/\.(js|css|html|svg|json)$/.test(req.path)) return next();
        let rel;
        try { rel = decodeURIComponent(req.path); } catch { return next(); }
        const file = path.join(clientDist, path.normalize(rel));
        if (!file.startsWith(clientDist)) return next();
        fs.stat(`${file}.gz`, (error, stat) => {
            if (error || !stat.isFile()) return next();
            res.set({ "Content-Encoding": "gzip", Vary: "Accept-Encoding" });
            res.type(path.extname(file));
            const cache = cacheHeaderFor(file);
            if (cache) res.set("Cache-Control", cache);
            res.sendFile(`${file}.gz`, (sendError) => { if (sendError && !res.headersSent) next(); });
        });
    });

    app.use(
        express.static(clientDist, {
            index: "index.html",
            setHeaders: (res, filePath) => {
                const cache = cacheHeaderFor(filePath);
                if (cache) res.setHeader("Cache-Control", cache);
            },
        })
    );

    // React Router needs the SPA entry point for direct navigation to client routes.
    app.get("*", (req, res, next) => {
        if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) {
            return next();
        }
        // A missing built file (an old page asking for a file from before an update) must be a real 404,
        // not the HTML page, so the browser notices the new version instead of failing on "<".
        if (req.path.startsWith("/assets/") || /\.[a-z0-9]{2,5}$/i.test(req.path)) {
            return res.status(404).end();
        }
        res.set("Cache-Control", "no-cache, no-store, must-revalidate");
        return res.sendFile(clientIndex);
    });
}

app.use((req, res) => {
    res.status(404).json({ status: "error", message: "Route not found." });
});

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
    console.error(error);
    res.status(error.status || 500).json({ status: "error", message: error.message || "Server error", ...(error.code ? { code: error.code } : {}) });
});

app.listen(PORT, "0.0.0.0", () => {
    console.log("");
    console.log("==============================================");
    console.log("   JOSHI'S COMMERCE ACADEMY - EXAM PORTAL API");
    console.log("==============================================");
    console.log(`Server:   http://localhost:${PORT}`);
    console.log(`Health:   http://localhost:${PORT}/api/health`);
    console.log("==============================================");
    // Emails are turned off except the hall ticket sent after verification, so the 5-day reminder mail no longer runs.
    // scheduleExamReminderJob();
    scheduleExpiredAttemptJob();
});
