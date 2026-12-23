const { query } = require("../db/pool");

// Position (0-based) of the candidate's seat among the centre's seats, in lab / seat-number order.
// Stable: it depends on where the seat sits in the lab layout, not on the order seats were handed out.
async function getSeatIndex(student, examId) {
    const [row] = await query(
        `SELECT t.rn FROM (
             SELECT s.seat_number, l.id AS lab_id,
                    row_number() OVER (ORDER BY l.name, length(s.seat_number), s.seat_number) AS rn
             FROM lab_seats s JOIN centre_labs l ON l.id = s.lab_id
             WHERE l.centre_id = $1
         ) t
         JOIN hall_tickets ht ON ht.seat_lab_id = t.lab_id AND ht.seat_number = t.seat_number
         WHERE ht.student_id = $2 AND ht.exam_id = $3
         ORDER BY ht.id DESC LIMIT 1`,
        [student.centre_id, student.id, examId]
    );
    return row ? Number(row.rn) - 1 : null;
}

// The block of `count` questions for a seat: the pool (in question order) is cut into blocks of
// `count`; the seat takes block (seatIndex mod number-of-blocks). A short last block wraps round to
// the start of the pool so every candidate still gets `count` questions.
function blockForSeat(pool, count, seatIndex) {
    const blocks = Math.ceil(pool.length / count);
    const start = (seatIndex % blocks) * count;
    return Array.from({ length: count }, (_, i) => pool[(start + i) % pool.length]);
}

// The question ids this attempt was given: its own saved set, or the exam's frozen set for attempts
// that pre-date personal sets.
async function getAttemptQuestionIds(attempt) {
    if (Array.isArray(attempt.question_order) && attempt.question_order.length) return attempt.question_order;
    const rows = await query("SELECT question_id FROM exam_questions WHERE exam_id = $1", [attempt.exam_id]);
    return rows.map((r) => r.question_id);
}

// ---- Scattered, non-overlapping question sets (replaces the old consecutive blocks) -------------------------------
// A small seeded random generator: the same seed always gives the same shuffle, so every candidate of an exam is
// worked out from the same fixed shuffle of the bank without the candidates having to know about each other.
function hashSeed(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function seededShuffle(items, seedText) {
    const rand = mulberry32(hashSeed(seedText));
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

// The bank holds `poolIds`, the exam asks `count` questions from it. Candidate number `index` (0, 1, 2 ... in the order the
// candidates start) gets `count` questions picked all over the bank, not a consecutive stretch of it, and NO question
// of one candidate is given to another candidate in the same round:
//   500 questions, 100 asked -> 5 candidates get 5 different sets of 100 with nothing in common.
// When more candidates come than the bank can serve without repeating (the 6th candidate in the example) a new round
// starts with a fresh shuffle of the bank.
function pickDisjointSet(poolIds, count, index, seedText) {
    const sorted = [...poolIds].sort((a, b) => a - b);
    const perRound = Math.max(1, Math.floor(sorted.length / count));
    const round = Math.floor(index / perRound);
    const slot = index % perRound;
    return seededShuffle(sorted, `${seedText}:round${round}`).slice(slot * count, slot * count + count);
}

// The candidate's own order: the first question differs from candidate to candidate (up to as many candidates as there
// are questions) and the rest is shuffled at random. A bank of 50 with 50 asked: if the 1st candidate starts with Q1,
// the 2nd starts with some other question, the 3rd with yet another ...
function orderWithDistinctFirst(ids, index, seedText, shuffleFn) {
    if (ids.length < 2) return [...ids];
    const firstOrder = seededShuffle([...ids].sort((a, b) => a - b), `${seedText}:first`);
    const first = firstOrder[index % firstOrder.length];
    return [first, ...shuffleFn(ids.filter((id) => id !== first))];
}

module.exports = {
    pickDisjointSet,
    orderWithDistinctFirst,
    seededShuffle, getSeatIndex, blockForSeat, getAttemptQuestionIds };
