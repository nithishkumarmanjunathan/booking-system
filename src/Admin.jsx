import React, { useEffect, useState } from 'react';
import { API_URL } from './App.jsx';

export default function Admin({ adminTaps = 5, onTapsUpdated }) {
  const [bookings, setBookings] = useState([]);
  const [stats, setStats] = useState({ total: 0, upcoming: 0, cancelled: 0 });
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Owner Settings (Change Password)
  const [showSettings, setShowSettings] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passLoading, setPassLoading] = useState(false);
  const [passMsg, setPassMsg] = useState(null);

  // Secret Login Taps setting
  const [tapsInput, setTapsInput] = useState(adminTaps);
  const [tapsLoading, setTapsLoading] = useState(false);
  const [tapsMsg, setTapsMsg] = useState(null);

  useEffect(() => {
    setTapsInput(adminTaps);
  }, [adminTaps]);

  async function fetchBookings() {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (dateFilter) params.set('date', dateFilter);
      if (statusFilter !== 'All') params.set('status', statusFilter);

      const res = await fetch(`${API_URL}/bookings?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to load bookings.');
      } else {
        setBookings(data.bookings || []);
        setStats(data.stats || { total: 0, upcoming: 0, cancelled: 0 });
      }
    } catch {
      setError('Cannot connect to server. Start the app with npm.cmd run dev.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchBookings();
  }, [dateFilter, statusFilter]);

  async function updateStatus(reference, newStatus) {
    setError('');
    try {
      const res = await fetch(`${API_URL}/bookings/${encodeURIComponent(reference)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not update status.');
        return;
      }
      fetchBookings();
    } catch {
      setError('Network error while updating booking.');
    }
  }

  async function deleteBooking(reference) {
    if (!window.confirm(`Permanently delete booking ${reference}?`)) return;
    setError('');
    try {
      const res = await fetch(`${API_URL}/bookings/${encodeURIComponent(reference)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not delete booking.');
        return;
      }
      fetchBookings();
    } catch {
      setError('Network error while deleting booking.');
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPassMsg(null);

    if (newPassword.trim().length < 4) {
      setPassMsg({ type: 'error', text: 'New password must be at least 4 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassMsg({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setPassLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/password`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const text = await res.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch {
        setPassMsg({
          type: 'error',
          text: 'Backend needs a quick restart to load this route. Press Ctrl+C in terminal and run npm.cmd run dev.',
        });
        return;
      }
      if (!res.ok) {
        setPassMsg({ type: 'error', text: data.error || 'Could not update password.' });
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassMsg({
        type: 'success',
        text: 'Password updated! Use the new password next time you unlock Owner Desk.',
      });
    } catch {
      setPassMsg({ type: 'error', text: 'Network error while updating password.' });
    } finally {
      setPassLoading(false);
    }
  }

  async function handleSaveTaps(e) {
    e.preventDefault();
    setTapsMsg(null);
    const val = Number(tapsInput);
    if (!Number.isInteger(val) || val < 1 || val > 15) {
      setTapsMsg({ type: 'error', text: 'Please enter a whole number between 1 and 15.' });
      return;
    }

    setTapsLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/taps`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taps: val }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTapsMsg({ type: 'error', text: data.error || 'Could not update tap count.' });
        return;
      }
      onTapsUpdated?.(data.adminTaps);
      setTapsMsg({
        type: 'success',
        text: `Saved! Clicking "Book Appointment" ${data.adminTaps} time(s) will now open Owner Access.`,
      });
    } catch {
      setTapsMsg({ type: 'error', text: 'Network error while saving tap setting.' });
    } finally {
      setTapsLoading(false);
    }
  }

  return (
    <div>
      <div className="metrics-row">
        <div className="metric-box">
          <div className="metric-label">Total Bookings</div>
          <div className="metric-value">{stats.total}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Upcoming</div>
          <div className="metric-value" style={{ color: 'var(--accent)' }}>
            {stats.upcoming}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Cancelled</div>
          <div className="metric-value" style={{ color: 'var(--err-ink)' }}>
            {stats.cancelled}
          </div>
        </div>
      </div>

      {showSettings && (
        <section className="panel" style={{ marginBottom: 18 }}>
          <div className="panel-head">
            <h2 className="panel-title">Owner Settings</h2>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => setShowSettings(false)}
            >
              Close
            </button>
          </div>

          <form onSubmit={handleChangePassword} style={{ maxWidth: 460 }}>
            <div style={{ marginBottom: 10 }}>
              <label className="field-label" htmlFor="cur-pass">Current Password</label>
              <input
                id="cur-pass"
                type={showPasswords ? 'text' : 'password'}
                placeholder="Enter current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>

            <div className="row-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="field-label" htmlFor="new-pass">New Password</label>
                <input
                  id="new-pass"
                  type={showPasswords ? 'text' : 'password'}
                  placeholder="Min 4 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label" htmlFor="conf-pass">Confirm New Password</label>
                <input
                  id="conf-pass"
                  type={showPasswords ? 'text' : 'password'}
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button type="submit" className="btn btn-primary" disabled={passLoading}>
                {passLoading ? 'Updating...' : 'Update Password'}
              </button>
              <button
                type="button"
                className="btn btn-soft"
                onClick={() => setShowPasswords((prev) => !prev)}
              >
                {showPasswords ? 'Hide Passwords' : 'Show Passwords'}
              </button>
            </div>

            {passMsg && <div className={`notice ${passMsg.type}`}>{passMsg.text}</div>}
          </form>

          <hr style={{ border: 'none', borderTop: '1px solid var(--line)', margin: '18px 0' }} />

          <form onSubmit={handleSaveTaps} style={{ maxWidth: 460 }}>
            <label className="field-label" htmlFor="taps-count">
              Secret Login Taps (Clicks on "Book Appointment")
            </label>
            <div className="composer">
              <input
                id="taps-count"
                type="number"
                min="1"
                max="15"
                value={tapsInput}
                onChange={(e) => setTapsInput(e.target.value)}
              />
              <button type="submit" className="btn btn-dark" disabled={tapsLoading}>
                {tapsLoading ? 'Saving...' : 'Save Taps'}
              </button>
            </div>
            {tapsMsg && <div className={`notice ${tapsMsg.type}`}>{tapsMsg.text}</div>}
          </form>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 className="panel-title">Appointments</h2>
            <span className="panel-sub">{bookings.length} shown</span>
          </div>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => {
              setPassMsg(null);
              setShowSettings((prev) => !prev);
            }}
          >
            {showSettings ? 'Hide Settings' : 'Settings'}
          </button>
        </div>

        <form
          className="filter-bar"
          onSubmit={(e) => {
            e.preventDefault();
            fetchBookings();
          }}
        >
          <div>
            <label className="field-label">Search</label>
            <input
              type="text"
              placeholder="Customer name, service, or ref (BK-1001)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label">Date</label>
            <input
              type="date"
              value={dateFilter}
              onClick={(e) => { try { e.target.showPicker?.(); } catch {} }}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="submit" className="btn btn-dark">
              Search
            </button>
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => {
                setSearch('');
                setDateFilter('');
                setStatusFilter('All');
              }}
            >
              Reset
            </button>
          </div>
        </form>

        <div className="status-tabs">
          {['All', 'Confirmed', 'Completed', 'Cancelled'].map((st) => (
            <button
              key={st}
              type="button"
              className={`service-pill ${statusFilter === st ? 'selected' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              {st}
            </button>
          ))}
        </div>

        {error && <div className="notice error">{error}</div>}

        {loading ? (
          <div className="empty-box">Loading appointments...</div>
        ) : bookings.length === 0 ? (
          <div className="empty-box">
            No appointments match right now. Try booking one from the Book Appointment tab.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Date</th>
                  <th>Time (IST)</th>
                  <th>Customer</th>
                  <th>Service</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b.reference}>
                    <td className="ref-code">{b.reference}</td>
                    <td>{b.date}</td>
                    <td>{b.timeLabel}</td>
                    <td style={{ fontWeight: 600 }}>{b.customerName}</td>
                    <td>{b.service}</td>
                    <td>
                      <span className={`badge badge-${b.status}`}>{b.status}</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {b.status === 'Confirmed' && (
                          <button
                            type="button"
                            className="btn btn-soft btn-sm"
                            onClick={() => updateStatus(b.reference, 'Completed')}
                          >
                            Complete
                          </button>
                        )}
                        {b.status !== 'Cancelled' && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => updateStatus(b.reference, 'Cancelled')}
                          >
                            Cancel
                          </button>
                        )}
                        {b.status === 'Cancelled' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => updateStatus(b.reference, 'Confirmed')}
                          >
                            Restore
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-soft btn-sm"
                          style={{ color: 'var(--err-ink)' }}
                          onClick={() => deleteBooking(b.reference)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
