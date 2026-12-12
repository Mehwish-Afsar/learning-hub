const router = require('express').Router();
const mongoose = require('mongoose');
const multer = require('multer');

const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const Course = require('../models/Course');
const { auth, requireRole } = require('../middleware/auth');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const allowedTypes = {
  '.pdf': 'application/pdf',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function validFile(file) {
  if (!file) return false;

  const ext = require('path').extname(file.originalname).toLowerCase();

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

async function deleteFile(fileId) {
  if (!fileId) return;

  try {
    await getBucket().delete(new mongoose.Types.ObjectId(fileId));
  } catch (err) {
    console.log('File delete error:', err.message);
  }
}

async function getCourse(courseId) {
  return Course.findById(courseId)
    .populate('instructor', 'name')
    .catch(() => null);
}

function canManage(course, user) {
  return (
    user.role === 'admin' ||
    (
      user.role === 'instructor' &&
      String(course.instructor._id) === user.id
    )
  );
}

function isEnrolled(course, user) {
  return course.students.some(
    (student) => String(student) === user.id
  );
}

// Create assignment (instructor/admin)
router.post(
  '/:courseId',
  auth,
  requireRole('instructor', 'admin'),
  upload.single('file'),
  async (req, res) => {
    try {
      const course = await getCourse(req.params.courseId);

      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }

      if (!canManage(course, req.user)) {
        return res.status(403).json({ message: 'Not allowed' });
      }

      const { title, description, dueDate } = req.body;

      if (!title || !title.trim()) {
        return res.status(400).json({ message: 'Title is required' });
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

      const assignment = await Assignment.create({
        course: course._id,
        instructor: req.user.id,
        title: title.trim(),
        description: description || '',
        dueDate: dueDate ? new Date(dueDate) : null,
        attachment,
      });

      res.status(201).json({
        message: 'Assignment created',
        assignment,
      });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Get assignments for a course
router.get('/course/:courseId', auth, async (req, res) => {
  const course = await getCourse(req.params.courseId);

  if (!course) {
    return res.status(404).json({ message: 'Course not found' });
  }

  if (!canManage(course, req.user) && !isEnrolled(course, req.user)) {
    return res.status(403).json({ message: 'Access denied' });
  }

  const assignments = await Assignment.find({ course: course._id })
    .sort({ createdAt: -1 })
    .lean();

  if (req.user.role === 'student') {
    const submissions = await Submission.find({
      student: req.user.id,
      assignment: { $in: assignments.map((a) => a._id) },
    }).select('assignment filename submittedAt');

    const byAssignment = new Map(
      submissions.map((s) => [String(s.assignment), s])
    );

    return res.json(assignments.map((a) => ({
      ...a,
      mySubmission: byAssignment.get(String(a._id)) || null,
    })));
  }

  res.json(assignments);
});

// Student submits or replaces their submission
router.post(
  '/:assignmentId/submit',
  auth,
  requireRole('student'),
  upload.single('file'),
  async (req, res) => {
    try {
      if (!req.file || !validFile(req.file)) {
        return res.status(400).json({
          message: 'Upload a valid PDF, PPT or PPTX file',
        });
      }

      const assignment = await Assignment.findById(req.params.assignmentId);

      if (!assignment) {
        return res.status(404).json({ message: 'Assignment not found' });
      }

      const course = await getCourse(assignment.course);

      if (!course || !isEnrolled(course, req.user)) {
        return res.status(403).json({ message: 'Access denied' });
      }

      const fileId = await saveFile(req.file);

      const oldSubmission = await Submission.findOne({
        assignment: assignment._id,
        student: req.user.id,
      });

            if (oldSubmission) {
        return res.status(400).json({
            message: 'You have already submitted this assignment.',
        });
        }

        await Submission.create({
            assignment: assignment._id,
            student: req.user.id,
            fileId,
            filename: req.file.originalname,
            contentType: req.file.mimetype,
            size: req.file.size,
            });

      res.status(201).json({ message: 'Assignment submitted successfully' });
    } catch (err) {
      res.status(500).json({ message: err.message });
    }
  }
);

// Instructor views submissions
router.get(
  '/:assignmentId/submissions',
  auth,
  requireRole('instructor', 'admin'),
  async (req, res) => {
    const assignment = await Assignment.findById(req.params.assignmentId);

    if (!assignment) {
      return res.status(404).json({ message: 'Assignment not found' });
    }

    const course = await getCourse(assignment.course);

    if (!course || !canManage(course, req.user)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const submissions = await Submission.find({
      assignment: assignment._id,
    })
      .populate('student', 'name email')
      .sort({ submittedAt: -1 });

    res.json(submissions);
  }
);

// Download assignment or submission file
router.get('/files/:fileId', auth, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.fileId)) {
      return res.status(400).json({ message: 'Invalid file ID' });
    }

    const fileId = new mongoose.Types.ObjectId(req.params.fileId);

    const assignment = await Assignment.findOne({
      'attachment.fileId': fileId,
    });

    const submission = await Submission.findOne({ fileId });

    if (!assignment && !submission) {
      return res.status(404).json({ message: 'File not found' });
    }

    let allowed = false;

    if (assignment) {
      const course = await getCourse(assignment.course);
      allowed = course && (
        canManage(course, req.user) ||
        isEnrolled(course, req.user)
      );
    }

    if (submission) {
    const linkedAssignment = await Assignment.findById(
        submission.assignment
    );

    if (!linkedAssignment) {
        return res.status(404).json({ message: 'Assignment not found' });
    }

    const course = await getCourse(linkedAssignment.course);

    allowed = course && (
        canManage(course, req.user) ||
        String(submission.student) === req.user.id
    );
    }

    if (!allowed) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const bucket = getBucket();
    const files = await bucket.find({ _id: fileId }).toArray();

    if (!files.length) {
      return res.status(404).json({ message: 'File not found' });
    }

    const file = files[0];

    res.set('Content-Type', file.contentType || 'application/octet-stream');
    res.set(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(file.filename)}"`
    );

    const stream = bucket.openDownloadStream(fileId);
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).end();
    });

    stream.pipe(res);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;