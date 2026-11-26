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

// A notification disappears for good as soon as it has been seen: the bell sends the ids it showed.
router.post(
    "/seen",
    asyncHandler(async (req, res) => {
        const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
        if (ids.length) await query("DELETE FROM admin_notifications WHERE id = ANY($1::int[])", [ids]);
        // Housekeeping: anything older than 30 days is dropped even if nobody opened it.
        await query("DELETE FROM admin_notifications WHERE created_at < now() - interval '30 days'");
        res.json({ status: "success" });
    })
);

module.exports = router;
