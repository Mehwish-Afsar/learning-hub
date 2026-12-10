const router = require('express').Router();
const Course = require('../models/Course');
const Progress = require('../models/Progress');
const { auth, requireRole } = require('../middleware/auth');

const getCourse = (id) => Course.findById(id).populate('instructor', 'name').catch(() => null);
const ownerId = (c) => (c.instructor ? String(c.instructor._id) : '');
const canManage = (c, u) => u.role === 'admin' || (u.role === 'instructor' && ownerId(c) === u.id);
const isEnrolled = (c, u) => c.students.some((s) => String(s) === u.id);

function percent(course, prog) {
  if (!course.lessons.length || !prog) return 0;
  const ids = course.lessons.map((l) => String(l._id));
  const done = prog.completedLessons.filter((id) => ids.includes(id)).length;
  return Math.round((done / ids.length) * 100);
}

const shape = (c) => ({
  id: c._id,
  title: c.title,
  description: c.description,
  category: c.category,
  instructor: c.instructor && c.instructor.name ? c.instructor.name : 'Unknown',
  studentCount: c.students.length,
  lessonCount: c.lessons.length,
  questionCount: c.quiz.length,
});

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Browse + search + filter (public)
router.get('/', async (req, res) => {
  const { search, category } = req.query;
  const q = {};
  if (search) {
    const rx = new RegExp(escapeRegex(String(search)), 'i');
    q.$or = [{ title: rx }, { description: rx }];
  }
  if (category && category !== 'all') q.category = String(category);
  const courses = await Course.find(q).populate('instructor', 'name').sort({ createdAt: -1 });
  res.json(courses.map(shape));
});

router.get('/categories', async (req, res) => {
  res.json((await Course.distinct('category')).sort());
});

router.get('/mine/enrolled', auth, requireRole('student'), async (req, res) => {
  const courses = await Course.find({ students: req.user.id }).populate('instructor', 'name');
  const progs = await Progress.find({ user: req.user.id, course: { $in: courses.map((c) => c._id) } });
  const byCourse = Object.fromEntries(progs.map((p) => [String(p.course), p]));
  res.json(courses.map((c) => ({ ...shape(c), progress: percent(c, byCourse[String(c._id)]) })));
});

router.get('/mine/teaching', auth, requireRole('instructor'), async (req, res) => {
  const courses = await Course.find({ instructor: req.user.id }).populate('instructor', 'name');
  res.json(courses.map(shape));
});

router.post('/', auth, requireRole('instructor', 'admin'), async (req, res) => {
  const { title, description, category } = req.body;
  if (!title || !description) return res.status(400).json({ message: 'Title and description are required' });
  const course = await Course.create({ title, description, category: category || 'General', instructor: req.user.id });
  await course.populate('instructor', 'name');
  res.status(201).json(shape(course));
});

// Course detail: lesson text and quiz are only visible to enrolled students and the owner/admin
router.get('/:id', auth, async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  const manage = canManage(c, req.user);
  const enrolled = isEnrolled(c, req.user);
  const full = manage || enrolled;
  const prog = enrolled ? await Progress.findOne({ user: req.user.id, course: c._id }) : null;
  const done = prog ? prog.completedLessons : [];
  res.json({
    ...shape(c),
    enrolled,
    canManage: manage,
    lessons: c.lessons.map((l) => ({
      id: l._id,
      title: l.title,
      content: full ? l.content : null,
      done: done.includes(String(l._id)),
    })),
    quiz: full
      ? c.quiz.map((q) => ({ id: q._id, question: q.question, options: q.options, ...(manage ? { answer: q.answer } : {}) }))
      : [],
    progress: {
      percent: percent(c, prog),
      quizBest: prog && prog.quizBest != null ? prog.quizBest : null,
      quizTotal: prog ? prog.quizTotal : null,
      quizAttempts: prog ? prog.quizAttempts || 0 : 0,
    },
  });
});

router.post('/:id/enroll', auth, requireRole('student'), async (req, res) => {
  const course = await Course.findById(req.params.id).catch(() => null);
  if (!course) return res.status(404).json({ message: 'Course not found' });
  if (course.students.some((s) => String(s) === req.user.id)) return res.status(409).json({ message: 'You are already enrolled' });
  course.students.push(req.user.id);
  await course.save();
  res.json({ message: 'Enrolled successfully' });
});

router.delete('/:id', auth, requireRole('instructor', 'admin'), async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  if (!canManage(c, req.user)) return res.status(403).json({ message: 'You can only delete your own courses' });
  await Progress.deleteMany({ course: c._id });
  await c.deleteOne();
  res.json({ message: 'Course deleted' });
});

// ---- Lessons (owner/admin) ----
router.post('/:id/lessons', auth, requireRole('instructor', 'admin'), async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  if (!canManage(c, req.user)) return res.status(403).json({ message: 'You can only edit your own courses' });
  const { title, content } = req.body;
  if (!title || !content) return res.status(400).json({ message: 'Lesson title and content are required' });
  c.lessons.push({ title, content });
  await c.save();
  res.status(201).json({ message: 'Lesson added' });
});

router.delete('/:id/lessons/:lessonId', auth, requireRole('instructor', 'admin'), async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  if (!canManage(c, req.user)) return res.status(403).json({ message: 'You can only edit your own courses' });
  c.lessons.pull({ _id: req.params.lessonId });
  await c.save();
  res.json({ message: 'Lesson deleted' });
});

// Student marks a lesson complete
router.post('/:id/lessons/:lessonId/complete', auth, requireRole('student'), async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  if (!isEnrolled(c, req.user)) return res.status(403).json({ message: 'Enroll in this course first' });
  if (!c.lessons.id(req.params.lessonId)) return res.status(404).json({ message: 'Lesson not found' });
  await Progress.findOneAndUpdate(
    { user: req.user.id, course: c._id },
    { $addToSet: { completedLessons: String(req.params.lessonId) } },
    { upsert: true }
  );
  res.json({ message: 'Lesson completed' });
});

// ---- Quiz ----
router.post('/:id/quiz/questions', auth, requireRole('instructor', 'admin'), async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  if (!canManage(c, req.user)) return res.status(403).json({ message: 'You can only edit your own courses' });
  const { question, options, answer } = req.body;
  const opts = Array.isArray(options) ? options.map((o) => String(o).trim()).filter(Boolean) : [];
  if (!question || opts.length < 2 || opts.length > 4) return res.status(400).json({ message: 'Add a question and 2 to 4 options' });
  if (!Number.isInteger(answer) || answer < 0 || answer >= opts.length) return res.status(400).json({ message: 'Choose which option is correct' });
  c.quiz.push({ question, options: opts, answer });
  await c.save();
  res.status(201).json({ message: 'Question added' });
});

router.delete('/:id/quiz/questions/:qid', auth, requireRole('instructor', 'admin'), async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  if (!canManage(c, req.user)) return res.status(403).json({ message: 'You can only edit your own courses' });
  c.quiz.pull({ _id: req.params.qid });
  await c.save();
  res.json({ message: 'Question deleted' });
});

router.post('/:id/quiz/submit', auth, requireRole('student'), async (req, res) => {
  const c = await getCourse(req.params.id);
  if (!c) return res.status(404).json({ message: 'Course not found' });
  if (!isEnrolled(c, req.user)) return res.status(403).json({ message: 'Enroll in this course first' });
  const { answers } = req.body;
  if (!c.quiz.length) return res.status(400).json({ message: 'This course has no quiz yet' });
  if (!Array.isArray(answers) || answers.length !== c.quiz.length || !answers.every(Number.isInteger))
    return res.status(400).json({ message: 'Answer every question before submitting' });
  const score = c.quiz.filter((q, i) => answers[i] === q.answer).length;
  const prog = await Progress.findOneAndUpdate(
    { user: req.user.id, course: c._id },
    { $inc: { quizAttempts: 1 }, $max: { quizBest: score }, $set: { quizTotal: c.quiz.length } },
    { upsert: true, new: true }
  );
  res.json({ score, total: c.quiz.length, best: prog.quizBest, correct: c.quiz.map((q) => q.answer) });
});

module.exports = router;
