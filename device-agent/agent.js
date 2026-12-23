#!/usr/bin/env node
// JCA Device Agent - lets "Settings > Device Restart" restart the WHOLE exam computer, not just the browser.
//
// A website cannot restart a computer by itself. This tiny program runs on each exam laptop / PC (in the background,
// started at sign-in) and listens ONLY on 127.0.0.1 (this computer, never the network). When the admin presses
// Restart Device, the exam page on that computer calls this agent, which then restarts the operating system.
//
//   GET  /info     -> this computer's name and LAN IP address(es) (the exam page reports them to Settings)
//   POST /restart  -> restarts the computer in a few seconds. Needs the shared key (X-Agent-Key).
//
// Safety: the key is set once on the server (DEVICE_AGENT_KEY) and in agent.config.json on the computers; the server
// gives it to a computer only while a restart is pending for that very candidate. ALLOWED_ORIGINS limits which site
// may call the agent. Phones / tablets cannot run this - a website can not restart a phone.
//
// Needs Node.js 18+ (no other packages). Config: agent.config.json next to this file, or environment variables.
"use strict";
const http = require("http");
const os = require("os");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");

const VERSION = "1.0.0";
let file = {};
try { file = JSON.parse(fs.readFileSync(path.join(__dirname, "agent.config.json"), "utf8")); } catch { /* optional */ }
const PORT = Number(process.env.JCA_AGENT_PORT || file.port || 17871);
const KEY = String(process.env.DEVICE_AGENT_KEY || file.key || "");
const ORIGINS = String(process.env.ALLOWED_ORIGINS || (file.allowedOrigins || []).join(",") || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
const DRY_RUN = process.env.DRY_RUN === "1" || file.dryRun === true;

function lanAddresses() {
    const out = [];
    for (const list of Object.values(os.networkInterfaces())) {
        for (const a of list || []) if (a.family === "IPv4" && !a.internal) out.push(a.address);
    }
    const priv = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
    return out.sort((x, y) => Number(priv(y)) - Number(priv(x)));
}

function restartCommand() {
    if (process.platform === "win32") return ["shutdown", ["/r", "/t", "5", "/f", "/c", "Restart requested by the exam administrator"]];
    if (process.platform === "darwin") return ["osascript", ["-e", 'tell application "System Events" to restart']];
    return ["sh", ["-c", "systemctl reboot || shutdown -r now"]];
}

function cors(req, res) {
    const origin = String(req.headers.origin || "").replace(/\/$/, "");
    if (origin && ORIGINS.length && !ORIGINS.includes(origin)) return false;
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Agent-Key");
    // Chrome / Edge ask for this when a public https page calls a program on the same computer (Private Network Access).
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    res.setHeader("Access-Control-Max-Age", "600");
    return true;
}
const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
function keyOk(req) {
    const given = Buffer.from(String(req.headers["x-agent-key"] || ""));
    const want = Buffer.from(KEY);
    return KEY.length > 0 && given.length === want.length && crypto.timingSafeEqual(given, want);
}

const server = http.createServer((req, res) => {
    if (!cors(req, res)) return send(res, 403, { ok: false, error: "origin not allowed" });
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    const url = (req.url || "").split("?")[0];
    if (req.method === "GET" && url === "/info") {
        return send(res, 200, { ok: true, agent: "jca-device-agent", version: VERSION, hostname: os.hostname(), platform: process.platform, ips: lanAddresses(), canRestart: KEY.length > 0 });
    }
    if (req.method === "POST" && url === "/restart") {
        if (!KEY) return send(res, 503, { ok: false, error: "agent has no key configured" });
        if (!keyOk(req)) return send(res, 401, { ok: false, error: "wrong key" });
        const [cmd, args] = restartCommand();
        console.log(`[${new Date().toISOString()}] restart requested${DRY_RUN ? " (dry run)" : ""}: ${cmd} ${args.join(" ")}`);
        send(res, 200, { ok: true, restarting: !DRY_RUN, dryRun: DRY_RUN, inSeconds: 5 });
        if (!DRY_RUN) setTimeout(() => { try { spawn(cmd, args, { detached: true, stdio: "ignore" }).unref(); } catch (e) { console.error("restart failed:", e.message); } }, 1500);
        return;
    }
    send(res, 404, { ok: false, error: "not found" });
});
server.on("error", (e) => { console.error("JCA Device Agent could not start:", e.message); process.exit(1); });
server.listen(PORT, "127.0.0.1", () => console.log(`JCA Device Agent ${VERSION} listening on 127.0.0.1:${PORT}${KEY ? "" : "  (WARNING: no key configured - restart disabled)"}${DRY_RUN ? "  [DRY RUN]" : ""}`));
