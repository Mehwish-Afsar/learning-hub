
import { useState, useEffect, useCallback, useRef } from 'react';
import { api, downloadFile } from './api';

export default function CourseDetail({ id, user, onBack }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);

  const [lf, setLf] = useState({ title: '', content: '' });
  const [lessonFile, setLessonFile] = useState(null);
  const [addingLesson, setAddingLesson] = useState(false);
  const [certificateLoading, setCertificateLoading] = useState(false);

  const [qf, setQf] = useState({
    question: '',
    o0: '',
    o1: '',
    o2: '',
    o3: '',
    answer: 0,
  });

  // Quiz timer states
  const [timeLeft, setTimeLeft] = useState(null);
  const [quizActive, setQuizActive] = useState(false);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizMinutes, setQuizMinutes] = useState('10');

  const submittedRef = useRef(false);

  // Assignment states
  const [assignments, setAssignments] = useState([]);

  const [assignmentForm, setAssignmentForm] = useState({
    title: '',
    description: '',
    dueDate: '',
  });

  const [assignmentFile, setAssignmentFile] = useState(null);
  const [submissionFiles, setSubmissionFiles] = useState({});
  const [submissions, setSubmissions] = useState({});
  const [submittingId, setSubmittingId] = useState(null);
  const [creatingAssignment, setCreatingAssignment] = useState(false);

  const student = user.role === 'student';

  // Load course
  const load = useCallback(
    () =>
      api('/courses/' + id)
        .then(setD)
        .catch((e) => setErr(e.message)),
    [id]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Load assignments
  const loadAssignments = useCallback(async () => {
    const data = await api(`/assignments/course/${id}`);

    setAssignments(
      Array.isArray(data) ? data : data.assignments || []
    );
  }, [id]);

  useEffect(() => {
    if (!d) return;

    if (student && !d.enrolled) {
      setAssignments([]);
      return;
    }

    if (d.canManage || d.enrolled) {
      loadAssignments().catch((e) => setErr(e.message));
    }
  }, [d, student, loadAssignments]);

  // Quiz settings
  useEffect(() => {
    if (d) {
      setQuizMinutes(String(d.quizTimeLimitMinutes || 10));
    }
  }, [d?.quizTimeLimitMinutes]);

  // Restore active quiz
  useEffect(() => {
    if (!d || !d.enrolled || user.role !== 'student' || !d.quiz.length) {
      return;
    }

    let cancelled = false;

    const restoreQuiz = async () => {
      try {
        const data = await api(`/courses/${id}/quiz/status`);

        if (cancelled) return;

        if (data.active) {
          setTimeLeft(data.remainingSeconds);
          setQuizActive(true);
          setResult(null);
          submittedRef.current = false;
        } else if (data.expired) {
          setErr(
            'Your previous quiz attempt has expired. You can start a new quiz.'
          );
        }
      } catch (e) {
        if (!cancelled) setErr(e.message);
      }
    };

    restoreQuiz();

    return () => {
      cancelled = true;
    };
  }, [id, d?.enrolled, d?.quiz?.length, user.role]);

  // Common action helper
  const run = async (fn) => {
    try {
      setErr('');
      await fn();
      await load();
    } catch (e) {
      setErr(e.message);
    }
  };

  // Start quiz
  const startQuiz = async () => {
    try {
      setErr('');
      setResult(null);
      setAnswers({});
      submittedRef.current = false;

      const data = await api(`/courses/${id}/quiz/start`, {
        method: 'POST',
      });

      setTimeLeft(data.remainingSeconds);
      setQuizActive(true);
    } catch (e) {
      setErr(e.message);
    }
  };

  // Submit quiz
  const submitQuiz = useCallback(async () => {
    if (submittedRef.current || quizSubmitting) return;

    submittedRef.current = true;
    setQuizSubmitting(true);
    setErr('');

    try {
      const list = d.quiz.map((q) =>
        answers[q.id] === undefined ? null : answers[q.id]
      );

      const data = await api(`/courses/${id}/quiz/submit`, {
        method: 'POST',
        body: { answers: list },
      });

      setResult(data);
      setQuizActive(false);
      setTimeLeft(null);

      await load();
    } catch (e) {
      setErr(e.message);
      submittedRef.current = false;
      setQuizActive(false);
      setTimeLeft(null);
    } finally {
      setQuizSubmitting(false);
    }
  }, [id, d, answers, quizSubmitting, load]);

  // Quiz countdown
  useEffect(() => {
    if (!quizActive || timeLeft === null) return;

    if (timeLeft <= 0) {
      submitQuiz();
      return;
    }

    const timer = setTimeout(() => {
      setTimeLeft((previous) => previous - 1);
    }, 1000);

    return () => clearTimeout(timer);
  }, [quizActive, timeLeft, submitQuiz]);

  const formatTime = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    const remaining = seconds % 60;

    return `${String(minutes).padStart(2, '0')}:${String(
      remaining
    ).padStart(2, '0')}`;
  };

  if (!d) {
    return <p className="muted">{err || 'Loading course...'}</p>;
  }

  const locked = !d.canManage && !d.enrolled;

  // Create assignment
  const createAssignment = async (e) => {
    e.preventDefault();

    try {
      setErr('');
      setCreatingAssignment(true);

      const formData = new FormData();

      formData.append('title', assignmentForm.title.trim());
      formData.append('description', assignmentForm.description);

      if (assignmentForm.dueDate) {
        formData.append('dueDate', assignmentForm.dueDate);
      }

      if (assignmentFile) {
        formData.append('file', assignmentFile);
      }

      const response = await api(`/assignments/${id}`, {
        method: 'POST',
        body: formData,
      });

      setAssignmentForm({
        title: '',
        description: '',
        dueDate: '',
      });

      setAssignmentFile(null);

      const fileInput = document.getElementById(
        'assignment-reference-file'
      );

      if (fileInput) fileInput.value = '';

      await loadAssignments();

      alert(response.message || 'Assignment created successfully!');
    } catch (e) {
      console.error('Create assignment error:', e);
      setErr(e.message);
    } finally {
      setCreatingAssignment(false);
    }
  };

  // Submit student assignment - only once
  const submitAssignment = async (assignmentId) => {
    const file = submissionFiles[assignmentId];

    if (!file) {
      setErr('Please select a PPT or PDF file first.');
      return;
    }

    try {
      setErr('');
      setSubmittingId(assignmentId);

      const formData = new FormData();
      formData.append('file', file);

      const response = await api(
        `/assignments/${assignmentId}/submit`,
        {
          method: 'POST',
          body: formData,
        }
      );

      await loadAssignments();

      setSubmissionFiles((previous) => ({
        ...previous,
        [assignmentId]: null,
      }));

      alert(response.message || 'Assignment submitted successfully!');
    } catch (e) {
      console.error('Assignment submission error:', e);
      setErr(e.message);
    } finally {
      setSubmittingId(null);
    }
  };

  // Instructor loads student submissions
  const loadSubmissions = async (assignmentId) => {
    try {
      setErr('');

      const data = await api(
        `/assignments/${assignmentId}/submissions`
      );

      setSubmissions((previous) => ({
        ...previous,
        [assignmentId]: Array.isArray(data)
          ? data
          : data.submissions || [],
      }));
    } catch (e) {
      console.error('Load submissions error:', e);
      setErr(e.message);
    }
  };

  // Add lesson with optional PPT/PDF
  const addLesson = async (e) => {
    e.preventDefault();

    try {
      setErr('');
      setAddingLesson(true);

      const formData = new FormData();

      formData.append('title', lf.title.trim());
      formData.append('content', lf.content.trim());

      if (lessonFile) {
        formData.append('file', lessonFile);
      }

      const response = await api(`/courses/${id}/lessons`, {
        method: 'POST',
        body: formData,
      });

      setLf({ title: '', content: '' });
      setLessonFile(null);

      const fileInput = document.getElementById('lesson-file');

      if (fileInput) fileInput.value = '';

      await load();

      alert(response.message || 'Lesson added successfully!');
    } catch (e) {
      console.error('Add lesson error:', e);
      setErr(e.message);
    } finally {
      setAddingLesson(false);
    }
  };

  // Download lesson attachment
  const downloadLessonFile = async (lesson) => {
    try {
      setErr('');

      const filename = lesson.attachment?.filename || 'lesson-file';

      await downloadFile(
        `/courses/${id}/lessons/${lesson.id}/file`,
        filename
      );
    } catch (e) {
      setErr(e.message);
    }
  };

  // Download certificate
  const downloadCertificate = async () => {
    try {
      setErr('');
      setCertificateLoading(true);

      await downloadFile(
        `/courses/${id}/certificate`,
        'LearnHub-Certificate.pdf'
      );
    } catch (e) {
      setErr(e.message);
    } finally {
      setCertificateLoading(false);
    }
  };

  // Add quiz question
  const addQuestion = (e) => {
    e.preventDefault();

    const options = [qf.o0, qf.o1, qf.o2, qf.o3];

    const keep = options
      .map((o, i) => ({ o: o.trim(), i }))
      .filter((x) => x.o);

    const answer = keep.findIndex(
      (x) => x.i === Number(qf.answer)
    );

    if (answer === -1) {
      setErr('Please select a valid correct option.');
      return;
    }

    run(async () => {
      await api(`/courses/${id}/quiz/questions`, {
        method: 'POST',
        body: {
          question: qf.question,
          options: keep.map((x) => x.o),
          answer,
        },
      });

      setQf({
        question: '',
        o0: '',
        o1: '',
        o2: '',
        o3: '',
        answer: 0,
      });
    });
  };

  // Save quiz settings
  const saveQuizSettings = (e) => {
    e.preventDefault();

    run(async () => {
      await api(`/courses/${id}/quiz/settings`, {
        method: 'PUT',
        body: {
          quizTimeLimitMinutes: Number(quizMinutes),
        },
      });
    });
  };

  return (
    <section>
      <button className="link" type="button" onClick={onBack}>
        Back to courses
      </button>

      <span className="tag">{d.category}</span>

      <h2>{d.title}</h2>
      <p>{d.description}</p>

      <p className="muted">
        By {d.instructor} · {d.studentCount} enrolled ·{' '}
        {d.lessonCount} lessons · {d.questionCount} quiz questions
      </p>

      {err && <p className="error">{err}</p>}

      {/* Student enrollment */}
      {student && !d.enrolled && (
        <button
          className="btn"
          type="button"
          onClick={() =>
            run(() =>
              api(`/courses/${id}/enroll`, {
                method: 'POST',
              })
            )
          }
        >
          Enroll to unlock lessons
        </button>
      )}

      {/* Student progress */}
      {student && d.enrolled && (
        <div className="panel">
          <strong>Your progress: {d.progress.percent}%</strong>

          <div className="bar">
            <div style={{ width: d.progress.percent + '%' }} />
          </div>

          <span className="muted">
            {d.progress.quizBest === null
              ? 'You have not taken the quiz yet.'
              : `Best quiz score: ${d.progress.quizBest} of ${d.progress.quizTotal} (${d.progress.quizAttempts} attempts)`}
          </span>

          {/* Certificate */}
          {d.progress.certificateAvailable ? (
            <div className="notice">
              <h3>Congratulations! Course Completed 🎉</h3>

              <p>
                You have completed all the required lessons
                {d.quiz.length > 0 ? ' and submitted the quiz' : ''}.
              </p>

              <button
                className="btn"
                type="button"
                onClick={downloadCertificate}
                disabled={certificateLoading}
              >
                {certificateLoading
                  ? 'Preparing Certificate...'
                  : 'Download Course Certificate PDF'}
              </button>
            </div>
          ) : (
            <p className="muted">
              Complete all lessons
              {d.quiz.length > 0 ? ' and submit the quiz' : ''}{' '}
              to unlock your certificate.
            </p>
          )}
        </div>
      )}

      {/* Lessons */}
      <h3>Lessons</h3>

      {d.lessons.length === 0 && (
        <p className="muted">No lessons yet.</p>
      )}

      {d.lessons.map((l, i) => (
        <div className="lesson" key={l.id}>
          <div className="lesson-head">
            <button
              className="link"
              type="button"
              onClick={() => {
                if (!locked) {
                  setOpen(open === l.id ? null : l.id);
                }
              }}
            >
              {i + 1}. {l.title}{' '}
              {l.done && <span className="badge">Done</span>}
            </button>

            {locked && (
              <span className="muted">Enroll to read</span>
            )}

            {d.canManage && (
              <button
                className="btn small danger"
                type="button"
                onClick={() =>
                  run(() =>
                    api(`/courses/${id}/lessons/${l.id}`, {
                      method: 'DELETE',
                    })
                  )
                }
              >
                Delete
              </button>
            )}
          </div>

          {/* Open lesson content */}
          {open === l.id && !locked && (
            <div className="lesson-body">
              <p>{l.content}</p>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: '10px',
                  marginTop: '12px',
                }}
              >
                {/* Lesson PPT/PDF download */}
                {l.attachment && (
                  <button
                    className="btn small"
                    type="button"
                    onClick={() => downloadLessonFile(l)}
                  >
                    Download Lesson File
                  </button>
                )}

                {/* Mark lesson as complete */}
                {student && !l.done && (
                  <button
                    className="btn small"
                    type="button"
                    onClick={() =>
                      run(() =>
                        api(
                          `/courses/${id}/lessons/${l.id}/complete`,
                          {
                            method: 'POST',
                          }
                        )
                      )
                    }
                  >
                    Mark as complete
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ))}

      {/* Instructor add lesson */}
      {d.canManage && (
        <form className="panel" onSubmit={addLesson}>
          <h3>Add a lesson</h3>

          <label>
            Title
            <input
              value={lf.title}
              onChange={(e) =>
                setLf({ ...lf, title: e.target.value })
              }
              required
            />
          </label>

          <label>
            Content
            <textarea
              rows="4"
              value={lf.content}
              onChange={(e) =>
                setLf({ ...lf, content: e.target.value })
              }
              required
            />
          </label>

          <label>
            Attach Lesson File (Optional - PDF/PPT/PPTX)
            <input
              id="lesson-file"
              type="file"
              accept=".pdf,.ppt,.pptx"
              onChange={(e) =>
                setLessonFile(e.target.files?.[0] || null)
              }
            />
          </label>

          {lessonFile && (
            <p className="muted">
              Selected file: {lessonFile.name}
            </p>
          )}

          <button
            className="btn"
            type="submit"
            disabled={addingLesson}
          >
            {addingLesson ? 'Adding Lesson...' : 'Add Lesson'}
          </button>
        </form>
      )}

      {/* Quiz */}
      <h3>Quiz</h3>

      {locked && (
        <p className="muted">Enroll to take the quiz.</p>
      )}

      {!locked && d.quiz.length === 0 && (
        <p className="muted">No quiz questions yet.</p>
      )}

      {/* Instructor quiz settings */}
      {d.canManage && (
        <form className="panel" onSubmit={saveQuizSettings}>
          <h3>Quiz Time Settings</h3>

          <label>
            Time limit (minutes)
            <input
              type="number"
              min="1"
              max="180"
              value={quizMinutes}
              onChange={(e) => setQuizMinutes(e.target.value)}
              required
            />
          </label>

          <p className="muted">
            Students will have {d.quizTimeLimitMinutes || 10} minutes
            to complete this quiz.
          </p>

          <button className="btn" type="submit">
            Save Quiz Time
          </button>
        </form>
      )}

      {/* Student quiz */}
      {student && d.enrolled && d.quiz.length > 0 && (
        <div className="panel">
          <h3>Course Quiz</h3>

          <p className="muted">
            Time limit: {d.quizTimeLimitMinutes || 10} minutes
          </p>

          {!quizActive && !result && (
            <button
              className="btn"
              type="button"
              onClick={startQuiz}
            >
              Start / Resume Quiz
            </button>
          )}

          {quizActive && (
            <div className="panel">
              <h3>
                Time Remaining:{' '}
                <span
                  style={{
                    color: timeLeft <= 60 ? 'red' : 'inherit',
                  }}
                >
                  {formatTime(timeLeft)}
                </span>
              </h3>

              <p className="muted">
                Your quiz is in progress. Refreshing the page will
                restore the remaining time.
              </p>
            </div>
          )}

          {d.quiz.map((q, qi) => (
            <fieldset className="question" key={q.id}>
              <legend>
                {qi + 1}. {q.question}
              </legend>

              {q.options.map((o, oi) => {
                const isCorrect =
                  result && result.correct[qi] === oi;

                const isWrong =
                  result &&
                  answers[q.id] === oi &&
                  result.correct[qi] !== oi;

                return (
                  <label
                    className={
                      'opt' +
                      (isCorrect
                        ? ' right'
                        : isWrong
                        ? ' wrong'
                        : '')
                    }
                    key={oi}
                  >
                    <input
                      type="radio"
                      name={q.id}
                      checked={answers[q.id] === oi}
                      disabled={!quizActive || !!result}
                      onChange={() =>
                        setAnswers({
                          ...answers,
                          [q.id]: oi,
                        })
                      }
                    />

                    {o}
                  </label>
                );
              })}

              {result && (
                <p className="muted">
                  Correct answer: {q.options[result.correct[qi]]}
                  <br />
                  Your answer:{' '}
                  {answers[q.id] === undefined
                    ? 'Not answered'
                    : q.options[answers[q.id]]}
                </p>
              )}
            </fieldset>
          ))}

          {quizActive && (
            <button
              className="btn"
              type="button"
              onClick={submitQuiz}
              disabled={quizSubmitting}
            >
              {quizSubmitting ? 'Submitting...' : 'Submit Quiz'}
            </button>
          )}

          {result && (
            <div className="notice">
              <h3>Quiz Result</h3>

              <p>
                You scored {result.score} of {result.total}.
              </p>

              <p>Your best score: {result.best}</p>

              <p>
                {result.score === result.total
                  ? 'Excellent! All answers are correct.'
                  : 'Quiz completed. Review your answers above.'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Instructor quiz questions */}
      {d.canManage &&
        d.quiz.map((q, qi) => (
          <div className="lesson" key={q.id}>
            <div className="lesson-head">
              <span>
                {qi + 1}. {q.question}{' '}
                <span className="muted">
                  (correct: {q.options[q.answer]})
                </span>
              </span>

              <button
                className="btn small danger"
                type="button"
                onClick={() =>
                  run(() =>
                    api(`/courses/${id}/quiz/questions/${q.id}`, {
                      method: 'DELETE',
                    })
                  )
                }
              >
                Delete
              </button>
            </div>
          </div>
        ))}

      {d.canManage && (
        <form className="panel" onSubmit={addQuestion}>
          <h3>Add a quiz question</h3>

          <label>
            Question
            <input
              value={qf.question}
              onChange={(e) =>
                setQf({ ...qf, question: e.target.value })
              }
              required
            />
          </label>

          {[0, 1, 2, 3].map((n) => (
            <label key={n}>
              Option {n + 1}
              {n > 1 ? ' (optional)' : ''}

              <input
                value={qf['o' + n]}
                onChange={(e) =>
                  setQf({
                    ...qf,
                    ['o' + n]: e.target.value,
                  })
                }
                required={n < 2}
              />
            </label>
          ))}

          <label>
            Correct option

            <select
              value={qf.answer}
              onChange={(e) =>
                setQf({ ...qf, answer: e.target.value })
              }
            >
              {[0, 1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  Option {n + 1}
                </option>
              ))}
            </select>
          </label>

          <button className="btn" type="submit">
            Add question
          </button>
        </form>
      )}

      {/* Assignments */}
      <h3>Assignments</h3>

      {student && !d.enrolled && (
        <p className="muted">Enroll to access assignments.</p>
      )}

      {assignments.length === 0 && (d.canManage || d.enrolled) && (
        <p className="muted">No assignments available yet.</p>
      )}

      {assignments.map((a) => (
        <div className="panel" key={a._id}>
          <h3>{a.title}</h3>

          <p>{a.description}</p>

          {a.dueDate && (
            <p className="muted">
              Due date: {new Date(a.dueDate).toLocaleDateString()}
            </p>
          )}

          {/* Reference file */}
          {a.attachment?.fileId && (
            <button
              className="btn small"
              type="button"
              onClick={() =>
                downloadFile(
                  `/assignments/files/${a.attachment.fileId}`,
                  a.attachment.filename || 'assignment-file'
                ).catch((e) => setErr(e.message))
              }
            >
              Download Assignment File
            </button>
          )}

          {/* Student section */}
          {student && d.enrolled && (
            <div>
              <h4>Your Submission</h4>

              {a.mySubmission ? (
                <div className="notice">
                  <strong>Assignment Submitted Successfully!</strong>

                  <p>File: {a.mySubmission.filename}</p>

                  <p>
                    Submitted on:{' '}
                    {new Date(
                      a.mySubmission.submittedAt
                    ).toLocaleString()}
                  </p>

                  <span className="badge">Submitted</span>

                  <p className="muted">
                    You have already submitted this assignment.
                  </p>
                </div>
              ) : (
                <>
                  <p className="muted">
                    You have not submitted this assignment yet.
                  </p>

                  <label>
                    Select PPT/PDF File
                    <input
                      type="file"
                      accept=".pdf,.ppt,.pptx"
                      onChange={(e) =>
                        setSubmissionFiles((previous) => ({
                          ...previous,
                          [a._id]: e.target.files?.[0] || null,
                        }))
                      }
                    />
                  </label>

                  {submissionFiles[a._id] && (
                    <p className="muted">
                      Selected file: {submissionFiles[a._id].name}
                    </p>
                  )}

                  <button
                    className="btn"
                    type="button"
                    disabled={
                      !submissionFiles[a._id] ||
                      submittingId === a._id
                    }
                    onClick={() => submitAssignment(a._id)}
                  >
                    {submittingId === a._id
                      ? 'Submitting...'
                      : 'Submit Assignment'}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Instructor submissions */}
          {d.canManage && (
            <div>
              <h4>Student Submissions</h4>

              <button
                className="btn small"
                type="button"
                onClick={() => loadSubmissions(a._id)}
              >
                View Student Submissions
              </button>

              {submissions[a._id]?.map((s) => (
                <div className="lesson" key={s._id}>
                  <h4>
                    {s.student?.name || 'Unknown Student'}
                  </h4>

                  <p className="muted">
                    Email: {s.student?.email || 'N/A'}
                  </p>

                  <p>File: {s.filename}</p>

                  <p className="muted">
                    Submitted on:{' '}
                    {new Date(s.submittedAt).toLocaleString()}
                  </p>

                  <span className="badge">Submitted</span>

                  <p>
                    <button
                      className="btn small"
                      type="button"
                      onClick={() =>
                        downloadFile(
                          `/assignments/files/${s.fileId}`,
                          s.filename || 'submission-file'
                        ).catch((e) => setErr(e.message))
                      }
                    >
                      Download Submission
                    </button>
                  </p>
                </div>
              ))}

              {submissions[a._id]?.length === 0 && (
                <p className="muted">
                  No student submissions yet.
                </p>
              )}
            </div>
          )}
        </div>
      ))}

      {/* Instructor creates assignment */}
      {d.canManage && (
        <form className="panel" onSubmit={createAssignment}>
          <h3>Create New Assignment</h3>

          <label>
            Assignment Title
            <input
              value={assignmentForm.title}
              onChange={(e) =>
                setAssignmentForm({
                  ...assignmentForm,
                  title: e.target.value,
                })
              }
              required
            />
          </label>

          <label>
            Description
            <textarea
              rows="3"
              value={assignmentForm.description}
              onChange={(e) =>
                setAssignmentForm({
                  ...assignmentForm,
                  description: e.target.value,
                })
              }
            />
          </label>

          <label>
            Due Date
            <input
              type="date"
              value={assignmentForm.dueDate}
              onChange={(e) =>
                setAssignmentForm({
                  ...assignmentForm,
                  dueDate: e.target.value,
                })
              }
            />
          </label>

          <label>
            Reference File (PPT/PDF)
            <input
              id="assignment-reference-file"
              type="file"
              accept=".pdf,.ppt,.pptx"
              onChange={(e) =>
                setAssignmentFile(e.target.files?.[0] || null)
              }
            />
          </label>

          {assignmentFile && (
            <p className="muted">
              Selected: {assignmentFile.name}
            </p>
          )}

          <button
            className="btn"
            type="submit"
            disabled={creatingAssignment}
          >
            {creatingAssignment
              ? 'Creating...'
              : 'Create Assignment'}
          </button>
        </form>
      )}
    </section>
  );
}
