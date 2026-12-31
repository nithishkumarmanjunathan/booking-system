import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Customer from './Customer.jsx';
import Admin from './Admin.jsx';

export const API_URL = import.meta.env.DEV ? 'http://localhost:3001/api' : '/api';

function App() {
  const [page, setPage] = useState('customer');
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Track 5 rapid clicks to open secret Owner Desk login
  const clickCountRef = useRef(0);
  const clickTimerRef = useRef(null);

  const [info, setInfo] = useState({
    businessName: 'GlowCare Studio',
    hoursLabel: 'Mon–Sat · 9:00 AM – 5:00 PM IST',
    services: ['Haircut', 'Beard Trim', 'Facial Cleanup', 'Hair Spa'],
    adminTaps: 5,
  });

  useEffect(() => {
    fetch(`${API_URL}/info`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setInfo(data);
      })
      .catch(() => {});
  }, []);

  function handleSecretTap() {
    if (page === 'admin') return;
    clickCountRef.current += 1;

    clearTimeout(clickTimerRef.current);
    clickTimerRef.current = setTimeout(() => {
      clickCountRef.current = 0;
    }, 2500);

    if (clickCountRef.current >= (info.adminTaps || 5)) {
      clickCountRef.current = 0;
      setPassword('');
      setAuthError('');
      setShowPasswordModal(true);
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    if (!password.trim()) {
      setAuthError('Please enter the admin password.');
      return;
    }

    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch(`${API_URL}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Incorrect password.');
        return;
      }
      setShowPasswordModal(false);
      setPassword('');
      setPage('admin');
    } catch {
      setAuthError('Cannot connect to server.');
    } finally {
      setAuthLoading(false);
    }
  }

  return (
    <div className="shell">
      <header className="header">
        <div>
          <h1 className="brand-title secret-trigger" onClick={handleSecretTap}>
            {info.businessName}
          </h1>
          <div className="brand-meta">
            <span className="live-dot" />
            <span>{info.hoursLabel} · 30-min appointments</span>
          </div>
        </div>

        {page === 'customer' ? (
          <button
            type="button"
            className="nav-btn active secret-trigger"
            onClick={handleSecretTap}
          >
            Book Appointment
          </button>
        ) : (
          <div className="nav-segment">
            <span className="nav-btn active" style={{ cursor: 'default' }}>
              Owner Desk
            </span>
            <button
              type="button"
              className="nav-btn"
              onClick={() => setPage('customer')}
            >
              Exit to Booking
            </button>
          </div>
        )}
      </header>

      {page === 'customer' ? (
        <Customer services={info.services} businessName={info.businessName} />
      ) : (
        <Admin
          adminTaps={info.adminTaps || 5}
          onTapsUpdated={(newTaps) =>
            setInfo((prev) => ({ ...prev, adminTaps: newTaps }))
          }
        />
      )}

      {showPasswordModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowPasswordModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 className="panel-title" style={{ marginBottom: 6 }}>
              Owner Access
            </h2>
            <p className="panel-sub" style={{ margin: '0 0 14px' }}>
              Enter the secret password to open the Admin Dashboard.
            </p>

            <form onSubmit={handleAdminLogin}>
              <label className="field-label" htmlFor="admin-pass">
                Password
              </label>
              <div className="composer">
                <input
                  id="admin-pass"
                  type={showPass ? 'text' : 'password'}
                  autoFocus
                  placeholder="Enter admin password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => setShowPass((prev) => !prev)}
                >
                  {showPass ? 'Hide' : 'Show'}
                </button>
              </div>

              {authError && <div className="notice error">{authError}</div>}

              <div style={{ display: 'flex', gap: 8, marginTop: 14, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => setShowPasswordModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={authLoading}
                >
                  {authLoading ? 'Checking...' : 'Unlock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
