const router = require('express').Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Course = require('../models/Course');
const Progress = require('../models/Progress');
const { sign, auth } = require('../middleware/auth');

const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, role: u.role });

router.post('/register', async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password) return res.status(400).json({ message: 'Name, email and password are required' });
    if (password.length < 6) return res.status(400).json({ message: 'Password must be at least 6 characters' });
    if (await User.findOne({ email: email.toLowerCase() })) return res.status(409).json({ message: 'Email is already registered' });
    const safeRole = role === 'instructor' ? 'instructor' : 'student'; // admin cannot be self-registered
    const user = await User.create({ name, email, password: await bcrypt.hash(password, 10), role: safeRole });
    res.status(201).json({ token: sign(user), user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ message: 'Could not register' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: (email || '').toLowerCase() });
    if (!user || !(await bcrypt.compare(password || '', user.password)))
      return res.status(401).json({ message: 'Incorrect email or password' });
    res.json({ token: sign(user), user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ message: 'Could not log in' });
  }
});

router.get('/me', auth, async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  res.json(publicUser(user));
});

// Update profile: name and/or password
router.put('/me', auth, async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ message: 'User not found' });
  const { name, currentPassword, newPassword } = req.body;
  if (name !== undefined) {
    if (!String(name).trim()) return res.status(400).json({ message: 'Name cannot be empty' });
    user.name = String(name).trim();
  }
  if (newPassword) {
    if (newPassword.length < 6) return res.status(400).json({ message: 'New password must be at least 6 characters' });
    if (!(await bcrypt.compare(currentPassword || '', user.password)))
      return res.status(400).json({ message: 'Current password is incorrect' });
    user.password = await bcrypt.hash(newPassword, 10);
  }
  await user.save();
  res.json({ token: sign(user), user: publicUser(user) });
});

// Role-specific numbers for the profile page
router.get('/me/stats', auth, async (req, res) => {
  if (req.user.role === 'student') {
    const [enrolledCourses, progs] = await Promise.all([
      Course.countDocuments({ students: req.user.id }),
      Progress.find({ user: req.user.id }),
    ]);
    const quizzes = progs.filter((p) => p.quizBest != null && p.quizTotal);
    const avg = quizzes.length ? Math.round((quizzes.reduce((a, p) => a + p.quizBest / p.quizTotal, 0) / quizzes.length) * 100) : null;
    return res.json({
      'Courses enrolled': enrolledCourses,
      'Lessons completed': progs.reduce((a, p) => a + p.completedLessons.length, 0),
      'Quizzes taken': quizzes.length,
      'Average quiz score': avg === null ? 'None yet' : avg + '%',
    });
  }
  if (req.user.role === 'instructor') {
    const courses = await Course.find({ instructor: req.user.id });
    return res.json({
      'Courses created': courses.length,
      'Total students': courses.reduce((a, c) => a + c.students.length, 0),
      'Lessons published': courses.reduce((a, c) => a + c.lessons.length, 0),
    });
  }
  res.json({ Role: 'Administrator' });
});

module.exports = router;
