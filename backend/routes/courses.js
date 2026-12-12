
const router = require('express').Router();
const mongoose = require('mongoose');
const multer = require('multer');
const PDFDocument = require('pdfkit');
const crypto = require('crypto');
const path = require('path');

const Course = require('../models/Course');
const Progress = require('../models/Progress');
const User = require('../models/User');
const { auth, requireRole } = require('../middleware/auth');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const allowedTypes = {
  '.pdf': 'application/pdf',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx':
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function validFile(file) {
  if (!file) return false;

  const ext = path.extname(file.originalname).toLowerCase();
  return allowedTypes[ext] === file.mimetype;
}

function getBucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
    bucketName: 'learnhubFiles',
  });
}

async function saveFile(file) {
  const bucket = getBucket();

  return new Promise((resolve, reject) => {
    const stream = bucket.openUploadStream(file.originalname, {
      contentType: file.mimetype,
    });

    stream.on('error', reject);
    stream.on('finish', () => resolve(stream.id));

    stream.end(file.buffer);
  });
}

const getCourse = (id) =>
  Course.findById(id)
    .populate('instructor', 'name')
    .catch(() => null);

const ownerId = (c) =>
  c.instructor ? String(c.instructor._id) : '';

const canManage = (c, u) =>
  u.role === 'admin' ||
  (u.role === 'instructor' && ownerId(c) === u.id);

const isEnrolled = (c, u) =>
  c.students.some((s) => String(s) === u.id);

function percent(course, prog) {
  if (!course.lessons.length || !prog) return 0;

  const ids = course.lessons.map((l) => String(l._id));

  const done = prog.completedLessons.filter(
    (id) => ids.includes(id)
  ).length;

  return Math.round((done / ids.length) * 100);
}

function isCourseComplete(course, prog) {
  if (!prog || course.lessons.length === 0) return false;

  const completed = new Set(
    prog.completedLessons.map(String)
  );

  const allLessonsComplete = course.lessons.every(
    (lesson) => completed.has(String(lesson._id))
  );

  const quizComplete =
    course.quiz.length === 0 ||
    (prog.quizAttempts || 0) >= 1;

  return allLessonsComplete && quizComplete;
}

const shape = (c) => ({
  id: c._id,
  title: c.title,
  description: c.description,
  category: c.category,
  instructor:
    c.instructor && c.instructor.name
      ? c.instructor.name
      : 'Unknown',
  studentCount: c.students.length,
  lessonCount: c.lessons.length,
  questionCount: c.quiz.length,
});

const escapeRegex = (s) =>
  s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Browse + search + filter
router.get('/', async (req, res) => {
  try {
    const { search, category } = req.query;
    const q = {};

    if (search) {
      const rx = new RegExp(
        escapeRegex(String(search)),
        'i'
      );

      q.$or = [
        { title: rx },
        { description: rx },
      ];
    }

    if (category && category !== 'all') {
      q.category = String(category);
    }

    const courses = await Course.find(q)
      .populate('instructor', 'name')
      .sort({ createdAt: -1 });

    res.json(courses.map(shape));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Course categories
router.get('/categories', async (req, res) => {
  try {
    res.json((await Course.distinct('category')).sort());
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Student enrolled courses
router.get(
  '/mine/enrolled',
  auth,
  requireRole('student'),
  async (req, res) => {
    try {
      const courses = await Course.find({
        students: req.user.id,
      }).populate('instructor', 'name');

      const progs = await Progress.find({
        user: req.user.id,
        course: { $in: courses.map((c) => c._id) },
      });

      const byCourse = Object.fromEntries(
        progs.map((p) => [String(p.course), p])
      );

      res.json(
        courses.map((c) => ({
          ...shape(c),
          progress: percent(
            c,
            byCourse[String(c._id)]
          ),
        }))
      );
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Instructor teaching courses
router.get(
  '/mine/teaching',
  auth,
  requireRole('instructor'),
  async (req, res) => {
    try {
      const courses = await Course.find({
        instructor: req.user.id,
      }).populate('instructor', 'name');

      res.json(courses.map(shape));
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Create course
router.post(
  '/',
  auth,
  requireRole('instructor', 'admin'),
  async (req, res) => {
    try {
      const { title, description, category } = req.body;

      if (!title || !description) {
        return res.status(400).json({
          message: 'Title and description are required',
        });
      }

      const course = await Course.create({
        title,
        description,
        category: category || 'General',
        instructor: req.user.id,
      });

      await course.populate('instructor', 'name');

      res.status(201).json(shape(course));
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Certificate PDF
router.get(
  '/:id/certificate',
  auth,
  requireRole('student'),
  async (req, res) => {
    try {
      const course = await getCourse(req.params.id);

      if (!course) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!isEnrolled(course, req.user)) {
        return res.status(403).json({
          message: 'Enroll in this course first',
        });
      }

      const prog = await Progress.findOne({
        user: req.user.id,
        course: course._id,
      });

      if (!isCourseComplete(course, prog)) {
        return res.status(400).json({
          message:
            'Complete all lessons and submit the quiz before downloading your certificate.',
        });
      }

      // Create certificate details only once
      if (!prog.certificateId) {
        prog.certificateId =
          'LH-' + crypto.randomUUID().toUpperCase();

        prog.completedAt = new Date();

        await prog.save();
      }

      const student = await User.findById(req.user.id)
        .select('name');

      if (!student) {
        return res.status(404).json({
          message: 'Student not found',
        });
      }

      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: 50,
      });

      res.setHeader(
        'Content-Type',
        'application/pdf'
      );

      res.setHeader(
        'Content-Disposition',
        'attachment; filename="LearnHub-Certificate.pdf"'
      );

      doc.pipe(res);

      const width = doc.page.width;
      const height = doc.page.height;

      // Certificate border
      doc
        .lineWidth(5)
        .strokeColor('#0F766E')
        .rect(25, 25, width - 50, height - 50)
        .stroke();

      doc
        .lineWidth(1)
        .strokeColor('#D4AF37')
        .rect(35, 35, width - 70, height - 70)
        .stroke();

      doc
        .font('Helvetica-Bold')
        .fontSize(18)
        .fillColor('#0F766E')
        .text('LEARNHUB', 0, 75, {
          align: 'center',
        });

      doc
        .font('Helvetica-Bold')
        .fontSize(34)
        .fillColor('#1F2937')
        .text('CERTIFICATE OF COMPLETION', 50, 130, {
          align: 'center',
          width: width - 100,
        });

      doc
        .font('Helvetica')
        .fontSize(17)
        .fillColor('#555555')
        .text('This certificate is proudly presented to', 50, 205, {
          align: 'center',
          width: width - 100,
        });

      doc
        .font('Helvetica-Bold')
        .fontSize(30)
        .fillColor('#0F766E')
        .text(student.name || 'Student', 50, 250, {
          align: 'center',
          width: width - 100,
        });

      doc
        .font('Helvetica')
        .fontSize(16)
        .fillColor('#555555')
        .text('For successfully completing the course', 50, 305, {
          align: 'center',
          width: width - 100,
        });

      doc
        .font('Helvetica-Bold')
        .fontSize(23)
        .fillColor('#1F2937')
        .text(course.title, 70, 345, {
          align: 'center',
          width: width - 140,
        });

      doc
        .font('Helvetica')
        .fontSize(13)
        .fillColor('#555555')
        .text(
          `Instructor: ${course.instructor?.name || 'LearnHub'}`,
          50,
          405,
          {
            align: 'center',
            width: width - 100,
          }
        );

      doc
        .font('Helvetica')
        .fontSize(12)
        .fillColor('#555555')
        .text(
          `Completion Date: ${new Date(
            prog.completedAt
          ).toLocaleDateString('en-GB')}`,
          50,
          430,
          {
            align: 'center',
            width: width - 100,
          }
        );

      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#777777')
        .text(
          `Certificate ID: ${prog.certificateId}`,
          50,
          height - 85,
          {
            align: 'center',
            width: width - 100,
          }
        );

      doc.end();
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          message: err.message,
        });
      }
    }
  }
);

// Course detail
router.get('/:id', auth, async (req, res) => {
  try {
    const c = await getCourse(req.params.id);

    if (!c) {
      return res.status(404).json({
        message: 'Course not found',
      });
    }

    const manage = canManage(c, req.user);
    const enrolled = isEnrolled(c, req.user);
    const full = manage || enrolled;

    const prog = enrolled
      ? await Progress.findOne({
          user: req.user.id,
          course: c._id,
        })
      : null;

    const done = prog ? prog.completedLessons : [];

    res.json({
      ...shape(c),
      enrolled,
      canManage: manage,

      quizTimeLimitMinutes:
        c.quizTimeLimitMinutes || 10,

      lessons: c.lessons.map((l) => ({
        id: l._id,
        title: l.title,
        content: full ? l.content : null,
        done: done.includes(String(l._id)),

        attachment:
          full && l.attachment?.fileId
            ? {
                filename: l.attachment.filename,
                contentType: l.attachment.contentType,
                size: l.attachment.size,
              }
            : null,
      })),

      quiz: full
        ? c.quiz.map((q) => ({
            id: q._id,
            question: q.question,
            options: q.options,
            ...(manage ? { answer: q.answer } : {}),
          }))
        : [],

      progress: {
        percent: percent(c, prog),
        quizBest:
          prog && prog.quizBest != null
            ? prog.quizBest
            : null,
        quizTotal: prog ? prog.quizTotal : null,
        quizAttempts: prog
          ? prog.quizAttempts || 0
          : 0,

        certificateAvailable:
          enrolled && isCourseComplete(c, prog),

        certificateId:
          prog?.certificateId || null,

        completedAt:
          prog?.completedAt || null,
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Download lesson attachment
router.get(
  '/:id/lessons/:lessonId/file',
  auth,
  async (req, res) => {
    try {
      const course = await getCourse(req.params.id);

      if (!course) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (
        !canManage(course, req.user) &&
        !isEnrolled(course, req.user)
      ) {
        return res.status(403).json({
          message: 'Access denied',
        });
      }

      const lesson = course.lessons.id(
        req.params.lessonId
      );

      if (!lesson || !lesson.attachment?.fileId) {
        return res.status(404).json({
          message: 'Lesson file not found',
        });
      }

      const fileId = lesson.attachment.fileId;
      const bucket = getBucket();

      const files = await bucket
        .find({ _id: fileId })
        .toArray();

      if (!files.length) {
        return res.status(404).json({
          message: 'File not found',
        });
      }

      const file = files[0];

      res.set(
        'Content-Type',
        file.contentType || 'application/octet-stream'
      );

      res.set(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(
          file.filename
        )}"`
      );

      const stream = bucket.openDownloadStream(fileId);

      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(404).end();
        }
      });

      stream.pipe(res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          message: err.message,
        });
      }
    }
  }
);

// Enroll in course
router.post(
  '/:id/enroll',
  auth,
  requireRole('student'),
  async (req, res) => {
    try {
      const course = await Course.findById(
        req.params.id
      ).catch(() => null);

      if (!course) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (
        course.students.some(
          (s) => String(s) === req.user.id
        )
      ) {
        return res.status(409).json({
          message: 'You are already enrolled',
        });
      }

      course.students.push(req.user.id);
      await course.save();

      res.json({
        message: 'Enrolled successfully',
      });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Delete course
router.delete(
  '/:id',
  auth,
  requireRole('instructor', 'admin'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!canManage(c, req.user)) {
        return res.status(403).json({
          message: 'You can only delete your own courses',
        });
      }

      await Progress.deleteMany({
        course: c._id,
      });

      await c.deleteOne();

      res.json({ message: 'Course deleted' });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// ---- Lessons ----

// Add lesson with optional PDF/PPT/PPTX
router.post(
  '/:id/lessons',
  auth,
  requireRole('instructor', 'admin'),
  upload.single('file'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!canManage(c, req.user)) {
        return res.status(403).json({
          message: 'You can only edit your own courses',
        });
      }

      const { title, content } = req.body;

      if (!title || !title.trim() || !content || !content.trim()) {
        return res.status(400).json({
          message: 'Lesson title and content are required',
        });
      }

      if (req.file && !validFile(req.file)) {
        return res.status(400).json({
          message: 'Only PDF, PPT and PPTX files are allowed',
        });
      }

      let attachment;

      if (req.file) {
        const fileId = await saveFile(req.file);

        attachment = {
          fileId,
          filename: req.file.originalname,
          contentType: req.file.mimetype,
          size: req.file.size,
        };
      }

      c.lessons.push({
        title: title.trim(),
        content: content.trim(),
        attachment,
      });

      await c.save();

      res.status(201).json({
        message: 'Lesson added successfully',
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// Delete lesson
router.delete(
  '/:id/lessons/:lessonId',
  auth,
  requireRole('instructor', 'admin'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!canManage(c, req.user)) {
        return res.status(403).json({
          message: 'You can only edit your own courses',
        });
      }

      c.lessons.pull({
        _id: req.params.lessonId,
      });

      await c.save();

      res.json({ message: 'Lesson deleted' });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// Student marks lesson complete
router.post(
  '/:id/lessons/:lessonId/complete',
  auth,
  requireRole('student'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!isEnrolled(c, req.user)) {
        return res.status(403).json({
          message: 'Enroll in this course first',
        });
      }

      if (!c.lessons.id(req.params.lessonId)) {
        return res.status(404).json({
          message: 'Lesson not found',
        });
      }

      await Progress.findOneAndUpdate(
        {
          user: req.user.id,
          course: c._id,
        },
        {
          $addToSet: {
            completedLessons: String(
              req.params.lessonId
            ),
          },
        },
        { upsert: true }
      );

      res.json({
        message: 'Lesson completed',
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// ---- Quiz ----

// Instructor/Admin sets quiz time limit
router.put(
  '/:id/quiz/settings',
  auth,
  requireRole('instructor', 'admin'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!canManage(c, req.user)) {
        return res.status(403).json({
          message: 'You can only edit your own courses',
        });
      }

      const minutes = Number(
        req.body.quizTimeLimitMinutes
      );

      if (
        !Number.isInteger(minutes) ||
        minutes < 1 ||
        minutes > 180
      ) {
        return res.status(400).json({
          message:
            'Quiz time must be between 1 and 180 minutes',
        });
      }

      c.quizTimeLimitMinutes = minutes;
      await c.save();

      res.json({
        message: 'Quiz time updated',
        quizTimeLimitMinutes: c.quizTimeLimitMinutes,
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// Check active quiz attempt
router.get(
  '/:id/quiz/status',
  auth,
  requireRole('student'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!isEnrolled(c, req.user)) {
        return res.status(403).json({
          message: 'Enroll in this course first',
        });
      }

      const prog = await Progress.findOne({
        user: req.user.id,
        course: c._id,
      });

      if (!prog || !prog.quizStartedAt) {
        return res.json({ active: false });
      }

      const durationSeconds =
        (c.quizTimeLimitMinutes || 10) * 60;

      const elapsedSeconds = Math.floor(
        (Date.now() -
          new Date(prog.quizStartedAt).getTime()) /
          1000
      );

      const remainingSeconds =
        durationSeconds - elapsedSeconds;

      if (remainingSeconds <= 0) {
        prog.quizStartedAt = null;
        await prog.save();

        return res.json({
          active: false,
          expired: true,
        });
      }

      res.json({
        active: true,
        startedAt: prog.quizStartedAt,
        durationSeconds,
        remainingSeconds,
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// Student starts quiz
router.post(
  '/:id/quiz/start',
  auth,
  requireRole('student'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!isEnrolled(c, req.user)) {
        return res.status(403).json({
          message: 'Enroll in this course first',
        });
      }

      if (!c.quiz.length) {
        return res.status(400).json({
          message: 'This course has no quiz yet',
        });
      }

      const durationSeconds =
        (c.quizTimeLimitMinutes || 10) * 60;

      let prog = await Progress.findOne({
        user: req.user.id,
        course: c._id,
      });

      if (prog && prog.quizStartedAt) {
        const elapsedSeconds = Math.floor(
          (Date.now() -
            new Date(prog.quizStartedAt).getTime()) /
            1000
        );

        const remainingSeconds =
          durationSeconds - elapsedSeconds;

        if (remainingSeconds > 0) {
          return res.json({
            startedAt: prog.quizStartedAt,
            durationSeconds,
            remainingSeconds,
          });
        }

        prog.quizStartedAt = null;
        await prog.save();

        return res.status(409).json({
          message:
            'Your previous quiz attempt has expired. Start a new attempt.',
        });
      }

      prog = await Progress.findOneAndUpdate(
        {
          user: req.user.id,
          course: c._id,
        },
        {
          $set: {
            quizStartedAt: new Date(),
          },
        },
        { upsert: true, new: true }
      );

      res.json({
        startedAt: prog.quizStartedAt,
        durationSeconds,
        remainingSeconds: durationSeconds,
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// Add quiz question
router.post(
  '/:id/quiz/questions',
  auth,
  requireRole('instructor', 'admin'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!canManage(c, req.user)) {
        return res.status(403).json({
          message: 'You can only edit your own courses',
        });
      }

      const { question, options, answer } = req.body;

      const opts = Array.isArray(options)
        ? options
            .map((o) => String(o).trim())
            .filter(Boolean)
        : [];

      if (!question || opts.length < 2 || opts.length > 4) {
        return res.status(400).json({
          message: 'Add a question and 2 to 4 options',
        });
      }

      if (
        !Number.isInteger(answer) ||
        answer < 0 ||
        answer >= opts.length
      ) {
        return res.status(400).json({
          message: 'Choose which option is correct',
        });
      }

      c.quiz.push({
        question,
        options: opts,
        answer,
      });

      await c.save();

      res.status(201).json({
        message: 'Question added',
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// Delete quiz question
router.delete(
  '/:id/quiz/questions/:qid',
  auth,
  requireRole('instructor', 'admin'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!canManage(c, req.user)) {
        return res.status(403).json({
          message: 'You can only edit your own courses',
        });
      }

      c.quiz.pull({
        _id: req.params.qid,
      });

      await c.save();

      res.json({
        message: 'Question deleted',
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

// Submit quiz
router.post(
  '/:id/quiz/submit',
  auth,
  requireRole('student'),
  async (req, res) => {
    try {
      const c = await getCourse(req.params.id);

      if (!c) {
        return res.status(404).json({
          message: 'Course not found',
        });
      }

      if (!isEnrolled(c, req.user)) {
        return res.status(403).json({
          message: 'Enroll in this course first',
        });
      }

      if (!c.quiz.length) {
        return res.status(400).json({
          message: 'This course has no quiz yet',
        });
      }

      const prog = await Progress.findOne({
        user: req.user.id,
        course: c._id,
      });

      if (!prog || !prog.quizStartedAt) {
        return res.status(400).json({
          message: 'Please start the quiz first',
        });
      }

      const durationSeconds =
        (c.quizTimeLimitMinutes || 10) * 60;

      const elapsedSeconds =
        (Date.now() -
          new Date(prog.quizStartedAt).getTime()) /
        1000;

      if (elapsedSeconds > durationSeconds) {
        prog.quizStartedAt = null;
        await prog.save();

        return res.status(400).json({
          message:
            'Quiz time has expired. Please start a new attempt.',
        });
      }

      const { answers } = req.body;

      if (
        !Array.isArray(answers) ||
        answers.length !== c.quiz.length ||
        !answers.every(
          (answer, i) =>
            answer === null ||
            (
              Number.isInteger(answer) &&
              answer >= 0 &&
              answer < c.quiz[i].options.length
            )
        )
      ) {
        return res.status(400).json({
          message: 'Invalid quiz answers',
        });
      }

      const score = c.quiz.filter(
        (q, i) => answers[i] === q.answer
      ).length;

      const updatedProgress =
        await Progress.findOneAndUpdate(
          {
            user: req.user.id,
            course: c._id,
          },
          {
            $inc: {
              quizAttempts: 1,
            },
            $max: {
              quizBest: score,
            },
            $set: {
              quizTotal: c.quiz.length,
              quizStartedAt: null,
            },
          },
          { upsert: true, new: true }
        );

      res.json({
        score,
        total: c.quiz.length,
        best: updatedProgress.quizBest,
        correct: c.quiz.map((q) => q.answer),
      });
    } catch (err) {
      res.status(500).json({
        message: err.message,
      });
    }
  }
);

module.exports = router;
