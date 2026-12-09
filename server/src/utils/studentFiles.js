const fs = require("fs");
const path = require("path");
const { query } = require("../db/pool");

// Stores a candidate's photo/signature in the database and returns the URL that serves it.
async function saveStudentFile(studentId, kind, file) {
    if (!file) return null;
    await query(
        `INSERT INTO student_files (student_id, kind, mime, data) VALUES ($1, $2, $3, $4)
         ON CONFLICT (student_id, kind) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now()`,
        [studentId, kind, file.mimetype, file.buffer]
    );
    return `/api/files/students/${studentId}/${kind}?v=${Date.now()}`;
}

// Saves whichever of photo/signature were uploaded and points the student row at them.
async function saveStudentUploads(studentId, files) {
    const photoUrl = await saveStudentFile(studentId, "photo", files?.photo?.[0]);
    const signatureUrl = await saveStudentFile(studentId, "signature", files?.signature?.[0]);
    if (photoUrl || signatureUrl) {
        await query(
            "UPDATE students SET photo_url = COALESCE($1, photo_url), signature_url = COALESCE($2, signature_url) WHERE id = $3",
            [photoUrl, signatureUrl, studentId]
        );
    }
    return { photoUrl, signatureUrl };
}

// Loads an image (Buffer) for PDF generation from either storage style: database-backed
// /api/files/students/... URLs, or legacy files under /uploads on disk. Null when missing.
async function loadImageBuffer(url) {
    if (!url) return null;
    // Exam logos are stored as data: URLs.
    const dataUrl = String(url).match(/^data:image\/[a-z+.-]+;base64,(.+)$/is);
    if (dataUrl) return Buffer.from(dataUrl[1], "base64");
    const m = String(url).match(/^\/api\/files\/students\/(\d+)\/(photo|signature)/);
    if (m) {
        const [row] = await query("SELECT data FROM student_files WHERE student_id = $1 AND kind = $2", [m[1], m[2]]);
        return row ? row.data : null;
    }
    const filePath = path.join(__dirname, "..", "..", String(url).replace(/^\//, "").split("?")[0]);
    return fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
}

// A returning candidate (same registration number) keeps the photo and signature from the earlier registration
// unless new ones are uploaded: they are copied to the new student record.
async function copyStudentFiles(fromStudentId, toStudentId) {
    await query(
        `INSERT INTO student_files (student_id, kind, mime, data)
         SELECT $2, kind, mime, data FROM student_files WHERE student_id = $1
         ON CONFLICT (student_id, kind) DO NOTHING`,
        [fromStudentId, toStudentId]
    );
    const rows = await query("SELECT kind FROM student_files WHERE student_id = $1", [toStudentId]);
    const has = (kind) => rows.some((r) => r.kind === kind);
    await query(
        `UPDATE students SET photo_url = CASE WHEN $2 AND photo_url IS NULL THEN $4 ELSE photo_url END,
                signature_url = CASE WHEN $3 AND signature_url IS NULL THEN $5 ELSE signature_url END
         WHERE id = $1`,
        [toStudentId, has("photo"), has("signature"), `/api/files/students/${toStudentId}/photo?v=${Date.now()}`, `/api/files/students/${toStudentId}/signature?v=${Date.now()}`]
    );
}

module.exports = { saveStudentFile, saveStudentUploads, loadImageBuffer, copyStudentFiles };
