import { useState, useEffect, useCallback } from 'react';
import { api } from './api';
import CourseDetail from './CourseDetail.jsx';
import Profile from './Profile.jsx';

function Auth({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'student' });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const data = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body: f });
      onLogin(data);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <form className="panel auth" onSubmit={submit}>
      <h2>{mode === 'login' ? 'Log in to LearnHub' : 'Create your account'}</h2>
      {mode === 'register' && (
        <>
          <label>Full name<input value={f.name} onChange={set('name')} required /></label>
          <label>I am a
            <select value={f.role} onChange={set('role')}>
              <option value="student">Student</option>
              <option value="instructor">Instructor</option>
            </select>
          </label>
        </>
      )}
      <label>Email<input type="email" value={f.email} onChange={set('email')} required /></label>
      <label>Password<input type="password" value={f.password} onChange={set('password')} required /></label>
      {error && <p className="error">{error}</p>}
      <button className="btn">{mode === 'login' ? 'Log in' : 'Sign up'}</button>
      <p className="muted">
        {mode === 'login' ? 'New here? ' : 'Already have an account? '}
        <a href="#" onClick={(e) => { e.preventDefault(); setError(''); setMode(mode === 'login' ? 'register' : 'login'); }}>
          {mode === 'login' ? 'Create an account' : 'Log in'}
        </a>
      </p>
    </form>
  );
}

function CourseCard({ c, onOpen, children }) {
  return (
    <article className="course">
      <span className="tag">{c.category}</span>
      <h3>{c.title}</h3>
      <p>{c.description}</p>
      {c.progress !== undefined && (
        <div className="bar" title={c.progress + '% complete'}><div style={{ width: c.progress + '%' }} /></div>
      )}
      <footer>
        <span className="muted">By {c.instructor} · {c.lessonCount} lessons · {c.studentCount} enrolled</span>
        <span className="actions">
          {onOpen && <button className="btn small" onClick={() => onOpen(c.id)}>Open</button>}
          {children}
        </span>
      </footer>
    </article>
  );
}

function Courses({ user, onOpen }) {
  const [courses, setCourses] = useState([]);
  const [enrolled, setEnrolled] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ search, category }).toString();
    setCourses(await api('/courses?' + qs));
    setCategories(await api('/courses/categories'));
    if (user?.role === 'student') setEnrolled((await api('/courses/mine/enrolled')).map((c) => c.id));
  }, [user, search, category]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const enroll = async (id) => {
    try { await api(`/courses/${id}/enroll`, { method: 'POST' }); setMsg('You are enrolled. Open the course to start.'); load(); }
    catch (err) { setMsg(err.message); }
  };

  return (
    <section>
      <h2>Browse courses</h2>
      <div className="filters">
        <input type="search" placeholder="Search by title or topic" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search courses" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filter by category">
          <option value="all">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      {msg && <p className="notice">{msg}</p>}
      {courses.length === 0 && <p className="muted">No courses match. Try a different search, or ask an instructor to add one.</p>}
      <div className="grid">
        {courses.map((c) => (
          <CourseCard key={c.id} c={c} onOpen={user ? onOpen : undefined}>
            {user?.role === 'student' && (
              enrolled.includes(c.id)
                ? <span className="badge">Enrolled</span>
                : <button className="btn small" onClick={() => enroll(c.id)}>Enroll</button>
            )}
            {!user && <span className="muted">Log in to enroll</span>}
          </CourseCard>
        ))}
      </div>
    </section>
  );
}

function StudentDash({ onOpen }) {
  const [courses, setCourses] = useState([]);
  useEffect(() => { api('/courses/mine/enrolled').then(setCourses); }, []);
  return (
    <section>
      <h2>My learning</h2>
      {courses.length === 0 && <p className="muted">You have not enrolled in any course yet. Open Courses to find one.</p>}
      <div className="grid">{courses.map((c) => <CourseCard key={c.id} c={c} onOpen={onOpen} />)}</div>
    </section>
  );
}

function InstructorDash({ onOpen }) {
  const [courses, setCourses] = useState([]);
  const [f, setF] = useState({ title: '', category: '', description: '' });
  const [error, setError] = useState('');
  const load = () => api('/courses/mine/teaching').then(setCourses);
  useEffect(() => { load(); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const add = async (e) => {
    e.preventDefault(); setError('');
    try { await api('/courses', { method: 'POST', body: f }); setF({ title: '', category: '', description: '' }); load(); }
    catch (err) { setError(err.message); }
  };
  const remove = async (id) => { await api(`/courses/${id}`, { method: 'DELETE' }); load(); };

  return (
    <section>
      <h2>My courses</h2>
      <form className="panel" onSubmit={add}>
        <h3>Add a course</h3>
        <label>Title<input value={f.title} onChange={set('title')} required /></label>
        <label>Category<input value={f.category} onChange={set('category')} placeholder="e.g. DevOps" /></label>
        <label>Description<textarea value={f.description} onChange={set('description')} rows="3" required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn">Publish course</button>
      </form>
      <div className="grid">
        {courses.map((c) => (
          <CourseCard key={c.id} c={c} onOpen={onOpen}><button className="btn small danger" onClick={() => remove(c.id)}>Delete</button></CourseCard>
        ))}
      </div>
    </section>
  );
}

function AdminDash({ me }) {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const load = () => { api('/admin/stats').then(setStats); api('/admin/users').then(setUsers); };
  useEffect(load, []);
  const remove = async (id) => { await api(`/admin/users/${id}`, { method: 'DELETE' }); load(); };

  return (
    <section>
      <h2>Platform overview</h2>
      {stats && (
        <div className="stats">
          {Object.entries(stats).map(([k, v]) => <div key={k}><strong>{v}</strong><span>{k}</span></div>)}
        </div>
      )}
      <h3>Users</h3>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td>{u.email}</td><td>{u.role}</td>
              <td>{u.id !== me.id && <button className="btn small danger" onClick={() => remove(u.id)}>Delete</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function App() {
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } });
    const [page, setPage] = useState(
    () => localStorage.getItem('page') || 'courses'
  );

  const [courseId, setCourseId] = useState(
    () => localStorage.getItem('courseId') || null
  );

  const open = (id) => {
    setCourseId(id);
    setPage('course');
  };

  // Save current page so refresh restores it
  useEffect(() => {
    localStorage.setItem('page', page);

    if (page === 'course' && courseId) {
      localStorage.setItem('courseId', courseId);
    } else {
      localStorage.removeItem('courseId');
    }
  }, [page, courseId]);

  const login = ({ token, user }) => {
    localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(user));
    setUser(user); setPage('dashboard');
  };
  const logout = () => { localStorage.clear(); setUser(null); setPage('courses'); };

  return (
    <>
      <header className="top">
        <h1>LearnHub</h1>
        <nav>
          <button className={page === 'courses' ? 'active' : ''} onClick={() => setPage('courses')}>Courses</button>
          {user && <button className={page === 'dashboard' ? 'active' : ''} onClick={() => setPage('dashboard')}>Dashboard</button>}
          {user && <button className={page === 'profile' ? 'active' : ''} onClick={() => setPage('profile')}>Profile</button>}
          {user ? <button onClick={logout}>Log out ({user.name})</button>
                : <button className={page === 'auth' ? 'active' : ''} onClick={() => setPage('auth')}>Log in</button>}
        </nav>
      </header>
      <main>
        {page === 'courses' && <Courses user={user} onOpen={open} />}
        {page === 'course' && user && courseId && (
          <CourseDetail
            id={courseId}
            user={user}
            onBack={() => {
              setCourseId(null);
              setPage('courses');
            }}
          />
        )}       
        {page === 'profile' && user && <Profile user={user} onUpdate={({ token, user: u }) => { localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(u)); setUser(u); }} />}
        {page === 'auth' && !user && <Auth onLogin={login} />}
        {page === 'dashboard' && user?.role === 'student' && <StudentDash onOpen={open} />}
        {page === 'dashboard' && user?.role === 'instructor' && <InstructorDash onOpen={open} />}
        {page === 'dashboard' && user?.role === 'admin' && <AdminDash me={user} />}
      </main>
    </>
  );
}
