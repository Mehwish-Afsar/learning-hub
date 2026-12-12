
const mongoose = require('mongoose');

const progressSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  course: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Course',
    required: true,
  },
  completedLessons: [String],
  quizBest: Number,
  quizTotal: Number,
  quizAttempts: Number,
  quizStartedAt: {
    type: Date,
    default: null,
  },

  // Certificate information
  certificateId: {
    type: String,
    default: null,
  },
  completedAt: {
    type: Date,
    default: null,
  },
});

progressSchema.index(
  { user: 1, course: 1 },
  { unique: true }
);

module.exports = mongoose.model('Progress', progressSchema);
