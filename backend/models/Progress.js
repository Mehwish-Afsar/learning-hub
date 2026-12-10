const mongoose = require('mongoose');

// One document per (student, course): which lessons are done and quiz results.
const progressSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  completedLessons: [String],
  quizBest: Number,
  quizTotal: Number,
  quizAttempts: Number,
});
progressSchema.index({ user: 1, course: 1 }, { unique: true });

module.exports = mongoose.model('Progress', progressSchema);
