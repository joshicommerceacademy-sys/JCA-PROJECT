const express = require("express");
const { query } = require("../db/pool");
const { asyncHandler } = require("../utils/asyncHandler");
const { requireAdmin } = require("../middleware/auth");

const router = express.Router();
router.use(requireAdmin);

// The bell: newest first, plus how many are still unread.
router.get(
    "/",
    asyncHandler(async (req, res) => {
        const items = await query(
            `SELECT id, type, title, message, student_id, exam_id, student_name, roll_number, read_at, created_at
             FROM admin_notifications ORDER BY created_at DESC, id DESC LIMIT 50`
        );
        const [{ n }] = await query("SELECT COUNT(*)::int AS n FROM admin_notifications WHERE read_at IS NULL");
        res.set("Cache-Control", "no-store");
        res.json({ status: "success", data: { items, unread: n } });
    })
);

router.post(
    "/read-all",
    asyncHandler(async (req, res) => {
        await query("UPDATE admin_notifications SET read_at = now() WHERE read_at IS NULL");
        // Keep the table small: anything older than 30 days is dropped.
        await query("DELETE FROM admin_notifications WHERE created_at < now() - interval '30 days'");
        res.json({ status: "success" });
    })
);

module.exports = router;
