const router = require('express').Router();
const User = require('../models/User');
const Course = require('../models/Course');
const { auth, requireRole } = require('../middleware/auth');

router.use(auth, requireRole('admin'));

router.get('/stats', async (req, res) => {
  const [users, students, instructors, courses] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ role: 'student' }),
    User.countDocuments({ role: 'instructor' }),
    Course.countDocuments(),
  ]);
  res.json({ users, students, instructors, courses });
});

router.get('/users', async (req, res) => {
  const users = await User.find().select('-password').sort({ createdAt: -1 });
  res.json(users.map((u) => ({ id: u._id, name: u.name, email: u.email, role: u.role })));
});

router.delete('/users/:id', async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ message: 'You cannot delete your own account' });
  await User.findByIdAndDelete(req.params.id).catch(() => null);
  res.json({ message: 'User deleted' });
});

module.exports = router;
