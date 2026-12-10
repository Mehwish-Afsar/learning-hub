import { useState, useEffect, useCallback } from 'react';
import { api } from './api';

export default function CourseDetail({ id, user, onBack }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [lf, setLf] = useState({ title: '', content: '' });
  const [qf, setQf] = useState({ question: '', o0: '', o1: '', o2: '', o3: '', answer: 0 });

  const load = useCallback(() => api('/courses/' + id).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn) => {
    try { setErr(''); await fn(); await load(); } catch (e) { setErr(e.message); }
  };

  if (!d) return <p className="muted">{err || 'Loading course...'}</p>;
  const student = user.role === 'student';
  const locked = !d.canManage && !d.enrolled;

  const addLesson = (e) => {
    e.preventDefault();
    run(async () => { await api(`/courses/${id}/lessons`, { method: 'POST', body: lf }); setLf({ title: '', content: '' }); });
  };
  const addQuestion = (e) => {
    e.preventDefault();
    const options = [qf.o0, qf.o1, qf.o2, qf.o3];
    const keep = options.map((o, i) => ({ o: o.trim(), i })).filter((x) => x.o);
    const answer = keep.findIndex((x) => x.i === Number(qf.answer));
    run(async () => {
      await api(`/courses/${id}/quiz/questions`, { method: 'POST', body: { question: qf.question, options: keep.map((x) => x.o), answer } });
      setQf({ question: '', o0: '', o1: '', o2: '', o3: '', answer: 0 });
    });
  };
  const submitQuiz = () =>
    run(async () => {
      const list = d.quiz.map((q) => (answers[q.id] === undefined ? null : answers[q.id]));
      setResult(await api(`/courses/${id}/quiz/submit`, { method: 'POST', body: { answers: list } }));
    });

  return (
    <section>
      <button className="link" onClick={onBack}>Back to courses</button>
      <span className="tag">{d.category}</span>
      <h2>{d.title}</h2>
      <p>{d.description}</p>
      <p className="muted">By {d.instructor} · {d.studentCount} enrolled · {d.lessonCount} lessons · {d.questionCount} quiz questions</p>
      {err && <p className="error">{err}</p>}

      {student && !d.enrolled && (
        <button className="btn" onClick={() => run(() => api(`/courses/${id}/enroll`, { method: 'POST' }))}>Enroll to unlock lessons</button>
      )}
      {student && d.enrolled && (
        <div className="panel">
          <strong>Your progress: {d.progress.percent}%</strong>
          <div className="bar"><div style={{ width: d.progress.percent + '%' }} /></div>
          <span className="muted">
            {d.progress.quizBest === null ? 'You have not taken the quiz yet.' : `Best quiz score: ${d.progress.quizBest} of ${d.progress.quizTotal} (${d.progress.quizAttempts} attempts)`}
          </span>
        </div>
      )}

      <h3>Lessons</h3>
      {d.lessons.length === 0 && <p className="muted">No lessons yet.</p>}
      {d.lessons.map((l, i) => (
        <div className="lesson" key={l.id}>
          <div className="lesson-head">
            <button className="link" onClick={() => !locked && setOpen(open === l.id ? null : l.id)}>
              {i + 1}. {l.title} {l.done && <span className="badge">Done</span>}
            </button>
            {locked && <span className="muted">Enroll to read</span>}
            {d.canManage && <button className="btn small danger" onClick={() => run(() => api(`/courses/${id}/lessons/${l.id}`, { method: 'DELETE' }))}>Delete</button>}
          </div>
          {open === l.id && !locked && (
            <div className="lesson-body">
              <p>{l.content}</p>
              {student && !l.done && (
                <button className="btn small" onClick={() => run(() => api(`/courses/${id}/lessons/${l.id}/complete`, { method: 'POST' }))}>Mark as complete</button>
              )}
            </div>
          )}
        </div>
      ))}

      {d.canManage && (
        <form className="panel" onSubmit={addLesson}>
          <h3>Add a lesson</h3>
          <label>Title<input value={lf.title} onChange={(e) => setLf({ ...lf, title: e.target.value })} required /></label>
          <label>Content<textarea rows="4" value={lf.content} onChange={(e) => setLf({ ...lf, content: e.target.value })} required /></label>
          <button className="btn">Add lesson</button>
        </form>
      )}

      <h3>Quiz</h3>
      {locked && <p className="muted">Enroll to take the quiz.</p>}
      {!locked && d.quiz.length === 0 && <p className="muted">No quiz questions yet.</p>}

      {student && d.enrolled && d.quiz.map((q, qi) => (
        <fieldset className="question" key={q.id}>
          <legend>{qi + 1}. {q.question}</legend>
          {q.options.map((o, oi) => (
            <label className={'opt' + (result ? (result.correct[qi] === oi ? ' right' : answers[q.id] === oi ? ' wrong' : '') : '')} key={oi}>
              <input type="radio" name={q.id} checked={answers[q.id] === oi} onChange={() => { setResult(null); setAnswers({ ...answers, [q.id]: oi }); }} />
              {o}
            </label>
          ))}
        </fieldset>
      ))}
      {student && d.enrolled && d.quiz.length > 0 && <button className="btn" onClick={submitQuiz}>Submit quiz</button>}
      {result && <p className="notice">You scored {result.score} of {result.total}. Your best is {result.best}.</p>}

      {d.canManage && d.quiz.map((q, qi) => (
        <div className="lesson" key={q.id}>
          <div className="lesson-head">
            <span>{qi + 1}. {q.question} <span className="muted">(correct: {q.options[q.answer]})</span></span>
            <button className="btn small danger" onClick={() => run(() => api(`/courses/${id}/quiz/questions/${q.id}`, { method: 'DELETE' }))}>Delete</button>
          </div>
        </div>
      ))}
      {d.canManage && (
        <form className="panel" onSubmit={addQuestion}>
          <h3>Add a quiz question</h3>
          <label>Question<input value={qf.question} onChange={(e) => setQf({ ...qf, question: e.target.value })} required /></label>
          {[0, 1, 2, 3].map((n) => (
            <label key={n}>Option {n + 1}{n > 1 ? ' (optional)' : ''}
              <input value={qf['o' + n]} onChange={(e) => setQf({ ...qf, ['o' + n]: e.target.value })} required={n < 2} />
            </label>
          ))}
          <label>Correct option
            <select value={qf.answer} onChange={(e) => setQf({ ...qf, answer: e.target.value })}>
              {[0, 1, 2, 3].map((n) => <option key={n} value={n}>Option {n + 1}</option>)}
            </select>
          </label>
          <button className="btn">Add question</button>
        </form>
      )}
    </section>
  );
}
