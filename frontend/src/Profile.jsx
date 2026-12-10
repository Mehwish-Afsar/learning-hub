import { useState, useEffect } from 'react';
import { api } from './api';

export default function Profile({ user, onUpdate }) {
  const [stats, setStats] = useState({});
  const [name, setName] = useState(user.name);
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => { api('/auth/me/stats').then(setStats).catch(() => {}); }, []);

  const save = async (body, done) => {
    setMsg(''); setErr('');
    try {
      const data = await api('/auth/me', { method: 'PUT', body });
      onUpdate(data);
      setMsg(done);
    } catch (e) { setErr(e.message); }
  };

  return (
    <section>
      <h2>My profile</h2>
      <p className="muted">{user.email} · {user.role}</p>
      <div className="stats">
        {Object.entries(stats).map(([k, v]) => <div key={k}><strong>{v}</strong><span>{k}</span></div>)}
      </div>
      {msg && <p className="notice">{msg}</p>}
      {err && <p className="error">{err}</p>}
      <form className="panel" onSubmit={(e) => { e.preventDefault(); save({ name }, 'Name updated.'); }}>
        <h3>Display name</h3>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <button className="btn">Save name</button>
      </form>
      <form className="panel" onSubmit={(e) => { e.preventDefault(); save(pw, 'Password changed.'); setPw({ currentPassword: '', newPassword: '' }); }}>
        <h3>Change password</h3>
        <label>Current password<input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} required /></label>
        <label>New password<input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} required /></label>
        <button className="btn">Change password</button>
      </form>
    </section>
  );
}
