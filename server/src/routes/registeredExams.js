const express = require("express");
const { query } = require("../db/pool");
const { asyncHandler, ApiError } = require("../utils/asyncHandler");
const { requireAdmin } = require("../middleware/auth");

const router = express.Router();
router.use(requireAdmin);

const SELECT_REGISTERED = `
    SELECT r.id, r.name, r.created_at, r.registration_number_required, r.roll_number_field,
           (SELECT COUNT(*) FROM students st WHERE st.registered_exam_id = r.id)::int AS student_count,
           (SELECT e.id FROM exams e WHERE e.registered_exam_id = r.id OR lower(e.name) = lower(r.name) LIMIT 1) AS scheduled_exam_id
    FROM registered_exams r
`;

router.get(
    "/",
    asyncHandler(async (req, res) => {
        const rows = await query(`${SELECT_REGISTERED} ORDER BY r.name`);
        res.json({ status: "success", data: rows });
    })
);

router.post(
    "/",
    asyncHandler(async (req, res) => {
        const name = String(req.body.name || "").trim();
        if (!name) throw new ApiError(400, "Exam name is required.");
        const [dup] = await query("SELECT id FROM registered_exams WHERE lower(name) = lower($1)", [name]);
        if (dup) throw new ApiError(409, "This exam name is already registered.");
        const [row] = await query(
            "INSERT INTO registered_exams (name, registration_number_required, roll_number_field) VALUES ($1, $2, $3) RETURNING id",
            [name, req.body.registrationNumber === true, req.body.rollNumber === true]
        );
        const [created] = await query(`${SELECT_REGISTERED} WHERE r.id = $1`, [row.id]);
        res.status(201).json({ status: "success", data: created });
    })
);

// Switch the optional Registration number / Roll number fields of this exam's registration form on or off.
router.patch(
    "/:id",
    asyncHandler(async (req, res) => {
        const [row] = await query("SELECT id FROM registered_exams WHERE id = $1", [req.params.id]);
        if (!row) throw new ApiError(404, "Registered exam not found.");
        const { registrationNumber, rollNumber } = req.body;
        await query(
            `UPDATE registered_exams SET registration_number_required = COALESCE($2, registration_number_required),
                    roll_number_field = COALESCE($3, roll_number_field) WHERE id = $1`,
            [row.id, typeof registrationNumber === "boolean" ? registrationNumber : null, typeof rollNumber === "boolean" ? rollNumber : null]
        );
        // A roll number rule that needs a field that was just switched off falls back to the automatic roll number.
        await query(
            `UPDATE exams e SET roll_number_source = 'auto' FROM registered_exams r
             WHERE e.registered_exam_id = r.id AND r.id = $1
               AND ((e.roll_number_source = 'registration' AND NOT r.registration_number_required)
                 OR (e.roll_number_source = 'entered' AND NOT r.roll_number_field))`,
            [row.id]
        );
        const [updated] = await query(`${SELECT_REGISTERED} WHERE r.id = $1`, [row.id]);
        res.json({ status: "success", data: updated });
    })
);

router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
        const [row] = await query(`${SELECT_REGISTERED} WHERE r.id = $1`, [req.params.id]);
        if (!row) throw new ApiError(404, "Registered exam not found.");
        if (row.scheduled_exam_id) throw new ApiError(409, "This exam is already scheduled — delete it from the Exam Schedule first.");
        if (row.student_count > 0) throw new ApiError(409, `${row.student_count} student(s) are registered for this exam, so it can't be removed.`);
        await query("DELETE FROM registered_exams WHERE id = $1", [req.params.id]);
        res.json({ status: "success", message: "Registered exam removed." });
    })
);

module.exports = router;
