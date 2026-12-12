
const mongoose = require('mongoose');

const lessonSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  content: {
    type: String,
    required: true,
  },
  attachment: {
    fileId: mongoose.Schema.Types.ObjectId,
    filename: String,
    contentType: String,
    size: Number,
  },
});

const questionSchema = new mongoose.Schema({
  question: {
    type: String,
    required: true,
    trim: true,
  },
  options: {
    type: [String],
    validate: (v) => v.length >= 2 && v.length <= 4,
  },
  answer: {
    type: Number,
    required: true,
  },
});

const courseSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
    },
    category: {
      type: String,
      default: 'General',
      trim: true,
    },
    quizTimeLimitMinutes: {
      type: Number,
      default: 10,
      min: 1,
      max: 180,
    },
    instructor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    students: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    lessons: [lessonSchema],
    quiz: [questionSchema],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Course', courseSchema);
