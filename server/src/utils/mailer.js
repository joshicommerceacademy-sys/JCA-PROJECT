const crypto = require("crypto");
const { query } = require("../db/pool");
const { ApiError } = require("./asyncHandler");

// The ONLY emails this system sends are: the hall ticket (automatically after a candidate is verified, or from the
// Hall Ticket page). Every other kind of email is refused here, in one place.
// (gmail_connection_test is the admin's own "Send test email" button on Settings.)
const ALLOWED_EMAIL_TYPES = new Set(["hall_ticket", "registration_number", "gmail_connection_test"]);

const RECONNECT_MESSAGE = "The Gmail connection has expired or was revoked by Google. Open Settings > Email and press Reconnect Gmail, then retry.";

// The refresh token saved by the Reconnect button (database) wins over the GOOGLE_REFRESH_TOKEN environment variable.
async function getRefreshToken() {
    try {
        const [row] = await query("SELECT gmail_refresh_token FROM app_settings WHERE id = 1");
        if (row && row.gmail_refresh_token) return row.gmail_refresh_token;
    } catch (error) {
        console.error("Could not read the saved Gmail token:", error.message);
    }
    return process.env.GOOGLE_REFRESH_TOKEN || null;
}

async function requiredGoogleConfig() {
    const missing = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GMAIL_USER"].filter((key) => !process.env[key]);
    const refreshToken = await getRefreshToken();
    if (!refreshToken) missing.push("GOOGLE_REFRESH_TOKEN (or press Connect Gmail on Settings > Email)");
    if (missing.length) {
        throw new Error(`Gmail API is not configured. Missing: ${missing.join(", ")}.`);
    }
    return refreshToken;
}

// One access token is reused until shortly before it expires (it lasts about an hour), instead of asking Google
// for a new one for every single email.
let cachedAccessToken = null;
let cachedUntil = 0;

async function rememberMailProblem(message) {
    try {
        await query("UPDATE app_settings SET gmail_error = $1, gmail_error_at = now() WHERE id = 1", [message]);
    } catch { /* settings row missing - nothing to record */ }
}

async function getAccessToken() {
    if (cachedAccessToken && Date.now() < cachedUntil) return cachedAccessToken;
    const refreshToken = await requiredGoogleConfig();
    const body = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
    });

    const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) {
        cachedAccessToken = null;
        if (data.error === "invalid_grant") {
            // Google no longer accepts the saved permission (typically a Google Cloud app still in "Testing" mode,
            // whose tokens last only 7 days, or access removed from the Google account). It must be reconnected.
            await rememberMailProblem(RECONNECT_MESSAGE);
            require("./notify").notify({
                type: "email", title: "Email connection expired",
                message: "Hall ticket emails cannot be sent. Open Settings > Email and press Reconnect Gmail.", dedupeMinutes: 60,
            });
            const error = new Error(RECONNECT_MESSAGE);
            error.code = "GMAIL_RECONNECT";
            throw error;
        }
        const detail = data.error_description || data.error || `HTTP ${response.status}`;
        throw new Error(`Google OAuth token refresh failed: ${detail}`);
    }
    cachedAccessToken = data.access_token;
    cachedUntil = Date.now() + Math.max(60, Number(data.expires_in || 3600) - 120) * 1000;
    return cachedAccessToken;
}

// Called after a successful (re)connection so the next email uses the new permission straight away.
function forgetAccessToken() {
    cachedAccessToken = null;
    cachedUntil = 0;
    lastCheck = { at: 0, result: null };
}

function encodeHeader(value) {
    return `=?UTF-8?B?${Buffer.from(String(value || ""), "utf8").toString("base64")}?=`;
}

function safeHeader(value) {
    return String(value || "").replace(/[\r\n]+/g, " ").trim();
}

function wrapBase64(value) {
    return Buffer.from(value).toString("base64").replace(/.{1,76}/g, "$&\r\n").trim();
}

function buildRawMessage({ to, subject, html, attachments = [] }) {
    if (!to || !String(to).trim()) throw new Error("Recipient email address is missing.");
    const fromEmail = safeHeader(process.env.GMAIL_USER);
    const fromName = safeHeader(process.env.EMAIL_FROM_NAME || "Joshi's Commerce Academy");
    const boundary = `jca_${crypto.randomBytes(18).toString("hex")}`;
    const lines = [
        `From: ${encodeHeader(fromName)} <${fromEmail}>`,
        `To: ${safeHeader(to)}`,
        `Subject: ${encodeHeader(subject)}`,
        "MIME-Version: 1.0",
    ];

    if (attachments.length) {
        lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`);
    }
    lines.push(
        'Content-Type: text/html; charset="UTF-8"',
        "Content-Transfer-Encoding: base64",
        "",
        wrapBase64(Buffer.from(String(html || ""), "utf8")),
    );

    for (const attachment of attachments) {
        const filename = safeHeader(attachment.filename || "attachment.pdf").replace(/["\\]/g, "_");
        const content = Buffer.isBuffer(attachment.content)
            ? attachment.content
            : Buffer.from(attachment.content || "");
        lines.push(
            `--${boundary}`,
            `Content-Type: ${safeHeader(attachment.contentType || "application/pdf")}; name="${filename}"`,
            "Content-Transfer-Encoding: base64",
            `Content-Disposition: attachment; filename="${filename}"`,
            "",
            wrapBase64(content),
        );
    }
    if (attachments.length) lines.push(`--${boundary}--`);

    return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

async function logEmail({ recipient, subject, type, status, error }) {
    try {
        await query(
            "INSERT INTO email_log (recipient, subject, type, status, error) VALUES ($1, $2, $3, $4, $5)",
            [recipient, subject, type, status, error || null]
        );
    } catch (logError) {
        console.error("Failed to write email_log:", logError.message);
    }
}

async function sendMail({ to, subject, html, attachments, type = "generic" }) {
    if (!ALLOWED_EMAIL_TYPES.has(type)) {
        throw new ApiError(403, "Email sending is turned off. The only emails sent are the hall ticket (after verification) and the registration number sent to a new candidate.");
    }
    try {
        let accessToken = await getAccessToken();
        const raw = buildRawMessage({ to, subject, html, attachments });
        const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ raw }),
        });
        const data = await response.json().catch(() => ({}));
        if (response.status === 401) forgetAccessToken();
        if (!response.ok || !data.id) {
            const detail = data.error?.message || data.error_description || `HTTP ${response.status}`;
            throw new Error(`Gmail API send failed: ${detail}`);
        }
        await query("UPDATE app_settings SET gmail_error = NULL, gmail_error_at = NULL WHERE id = 1 AND gmail_error IS NOT NULL").catch(() => {});
        await logEmail({ recipient: to, subject, type, status: "sent" });
        return { messageId: data.id, threadId: data.threadId, provider: "gmail_api" };
    } catch (error) {
        await logEmail({ recipient: to || "unknown", subject: subject || "(no subject)", type, status: "failed", error: error.message });
        console.error("Gmail API email error:", error.message);
        throw error;
    }
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendMailBatch(items, sendFn, delayMs = Number(process.env.MAIL_SEND_DELAY_MS) || 1500) {
    const results = { succeeded: [], failed: [] };
    for (const item of items) {
        try {
            await sendFn(item);
            results.succeeded.push(item);
        } catch (error) {
            // Emails turned off: stop at once instead of failing (and waiting) for every candidate.
            if (error.status === 403 && /turned off/.test(error.message)) throw error;
            // Gmail permission expired: every other email would fail the same way, so tell the admin once.
            if (error.code === "GMAIL_RECONNECT") { results.failed.push({ item, error: error.message }); for (const rest of items.slice(items.indexOf(item) + 1)) results.failed.push({ item: rest, error: error.message }); return results; }
            console.error(`Mail failed for ${item.email || item.to}:`, error.message);
            results.failed.push({ item, error: error.message });
        }
        await sleep(delayMs);
    }
    return results;
}

// Settings > Email: is the saved Gmail permission really working right now? Asks Google for an access token (no email is
// sent). A successful answer also clears an old "reconnect" warning left behind by an earlier failure. The answer is
// kept for a minute so the Settings page polling does not hammer Google.
let lastCheck = { at: 0, result: null };
async function checkConnection({ force = false } = {}) {
    if (!force && lastCheck.result && Date.now() - lastCheck.at < 60_000) return lastCheck.result;
    let result;
    try {
        await getAccessToken();
        await query("UPDATE app_settings SET gmail_error = NULL, gmail_error_at = NULL WHERE id = 1 AND gmail_error IS NOT NULL").catch(() => {});
        result = { ok: true, reconnect: false, error: null };
    } catch (error) {
        // "Reconnect" only when Google really refused the saved permission; a network hiccup is not a lost connection.
        result = { ok: false, reconnect: error.code === "GMAIL_RECONNECT", error: error.message };
    }
    lastCheck = { at: Date.now(), result };
    return result;
}
function resetConnectionCheck() { lastCheck = { at: 0, result: null }; }

module.exports = { sendMail, sendMailBatch, forgetAccessToken, getRefreshToken, checkConnection, resetConnectionCheck };
