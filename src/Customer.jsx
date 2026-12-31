import React, { useEffect, useState } from 'react';
import { API_URL } from './App.jsx';

function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

export default function Customer({ services, businessName }) {
  const [customerName, setCustomerName] = useState('');
  const [service, setService] = useState(services[0] || 'Haircut');

  // Chat assistant state
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      sender: 'bot',
      text: `Welcome to ${businessName}. Tell me when you'd like to drop in—like "Book tomorrow at 4 PM" or "Saturday morning".`,
    },
  ]);

  // Slot calendar state
  const [selectedDate, setSelectedDate] = useState(getTodayIST());
  const [slotsData, setSlotsData] = useState({ slots: [], closedReason: '' });
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [pendingSlot, setPendingSlot] = useState(null);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Manage existing booking state
  const [lookupRef, setLookupRef] = useState('');
  const [managedBooking, setManagedBooking] = useState(null);
  const [manageLoading, setManageLoading] = useState(false);
  const [manageMsg, setManageMsg] = useState(null);
  const [newDate, setNewDate] = useState(getTodayIST());
  const [newTime, setNewTime] = useState('16:00');
  const [rescheduleAlts, setRescheduleAlts] = useState([]);

  useEffect(() => {
    if (services.length && !services.includes(service)) {
      setService(services[0]);
    }
  }, [services, service]);

  async function loadSlots(dateToLoad) {
    setSlotsLoading(true);
    try {
      const res = await fetch(`${API_URL}/slots?date=${encodeURIComponent(dateToLoad)}`);
      const data = await res.json();
      if (!res.ok) {
        setSlotsData({ slots: [], closedReason: data.error || 'Could not load slots.' });
      } else {
        setSlotsData({ slots: data.slots || [], closedReason: data.closedReason || '' });
      }
    } catch {
      setSlotsData({ slots: [], closedReason: 'Server offline. Start the app with npm.cmd run dev.' });
    } finally {
      setSlotsLoading(false);
    }
  }

  useEffect(() => {
    loadSlots(selectedDate);
  }, [selectedDate]);

  async function handleSendChat(textOverride) {
    const text = (textOverride ?? chatInput).trim();
    if (!text) return;

    setFeedback(null);
    setMessages((prev) => [...prev, { sender: 'user', text }]);
    if (!textOverride) setChatInput('');
    setChatLoading(true);

    try {
      const res = await fetch(`${API_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, service }),
      });
      const data = await res.json();

      if (data.date) {
        setSelectedDate(data.date);
        loadSlots(data.date);
      }

      if (data.canConfirm && data.requestedSlot) {
        setPendingSlot(data.requestedSlot);
      }

      setMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: data.reply || 'Sorry, could you try phrasing that with a day and time?',
          canConfirm: Boolean(data.canConfirm),
          requestedSlot: data.requestedSlot || null,
          alternatives: data.alternatives || [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { sender: 'bot', text: 'Unable to reach the booking server right now.' },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  async function handleConfirmBooking(slotToBook) {
    const target = slotToBook || pendingSlot;
    if (!target) return;

    if (!customerName.trim()) {
      setFeedback({ type: 'error', text: 'Please enter your name above before confirming.' });
      return;
    }

    setBookingLoading(true);
    setFeedback(null);

    try {
      const res = await fetch(`${API_URL}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          service,
          date: target.date,
          time: target.time,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Could not save booking.' });
        if (data.alternatives?.length) {
          setMessages((prev) => [
            ...prev,
            {
              sender: 'bot',
              text: `${data.error} Here are nearby open times:`,
              alternatives: data.alternatives,
            },
          ]);
        }
        loadSlots(selectedDate);
        return;
      }

      // Reference is shown ONLY after the SQLite write succeeds
      const saved = data.booking;
      setPendingSlot(null);
      setLookupRef(saved.reference);
      setManagedBooking(saved);
      setManageMsg(null);
      setFeedback({
        type: 'success',
        text: `Confirmed! Ref ${saved.reference} — ${saved.service} on ${saved.date} at ${saved.timeLabel} IST.`,
      });
      setMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: `All set! Your appointment is saved under reference ${saved.reference} (${saved.service}, ${saved.date} at ${saved.timeLabel} IST).`,
        },
      ]);
      loadSlots(saved.date);
    } catch {
      setFeedback({ type: 'error', text: 'Network error while saving your appointment.' });
    } finally {
      setBookingLoading(false);
    }
  }

  async function handleLookupBooking(e) {
    e.preventDefault();
    const ref = lookupRef.trim().toUpperCase();
    if (!ref) return;

    setManageLoading(true);
    setManageMsg(null);
    setRescheduleAlts([]);
    try {
      const res = await fetch(`${API_URL}/bookings/${encodeURIComponent(ref)}`);
      const data = await res.json();
      if (!res.ok) {
        setManagedBooking(null);
        setManageMsg({ type: 'error', text: data.error || 'Booking not found.' });
      } else {
        setManagedBooking(data.booking);
        setNewDate(data.booking.date);
        setNewTime(data.booking.time);
      }
    } catch {
      setManageMsg({ type: 'error', text: 'Could not reach the server.' });
    } finally {
      setManageLoading(false);
    }
  }

  async function handleCancelBooking() {
    if (!managedBooking) return;
    setManageLoading(true);
    setManageMsg(null);
    try {
      const res = await fetch(`${API_URL}/bookings/${encodeURIComponent(managedBooking.reference)}/cancel`, {
        method: 'PATCH',
      });
      const data = await res.json();
      if (!res.ok) {
        setManageMsg({ type: 'error', text: data.error || 'Could not cancel booking.' });
      } else {
        setManagedBooking(data.booking);
        setManageMsg({
          type: 'success',
          text: `Cancelled ${data.booking.reference}. That slot is now open again.`,
        });
        loadSlots(selectedDate);
      }
    } catch {
      setManageMsg({ type: 'error', text: 'Network error while cancelling.' });
    } finally {
      setManageLoading(false);
    }
  }

  async function handleRescheduleBooking(overrideDate, overrideTime) {
    if (!managedBooking) return;
    const targetDate = overrideDate || newDate;
    const targetTime = overrideTime || newTime;

    setManageLoading(true);
    setManageMsg(null);
    setRescheduleAlts([]);
    try {
      const res = await fetch(
        `${API_URL}/bookings/${encodeURIComponent(managedBooking.reference)}/reschedule`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date: targetDate, time: targetTime }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setManageMsg({
          type: 'error',
          text: `${data.error} Your original slot (${managedBooking.date} at ${managedBooking.timeLabel}) is still reserved.`,
        });
        setRescheduleAlts(data.alternatives || []);
      } else {
        setManagedBooking(data.booking);
        setNewDate(data.booking.date);
        setNewTime(data.booking.time);
        setManageMsg({
          type: 'success',
          text: `Moved ${data.booking.reference} to ${data.booking.date} at ${data.booking.timeLabel}.`,
        });
        loadSlots(selectedDate);
      }
    } catch {
      setManageMsg({ type: 'error', text: 'Network error while rescheduling.' });
    } finally {
      setManageLoading(false);
    }
  }

  return (
    <div className="workspace-grid">
      {/* Left: Customer details & booking chat */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">Reception Desk</h2>
          <span className="panel-sub">Chat to find & book a time</span>
        </div>

        <div style={{ marginBottom: 14 }}>
          <label className="field-label" htmlFor="cust-name">Your Name</label>
          <input
            id="cust-name"
            type="text"
            placeholder="Enter your name (e.g. Nithish)"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
        </div>

        <div>
          <span className="field-label">Select Service (30 min)</span>
          <div className="service-pills">
            {services.map((svc) => (
              <button
                key={svc}
                type="button"
                className={`service-pill ${service === svc ? 'selected' : ''}`}
                onClick={() => setService(svc)}
              >
                {svc}
              </button>
            ))}
          </div>
        </div>

        <div className="chat-stream">
          {messages.map((m, idx) => (
            <div key={idx} className={`bubble-row ${m.sender}`}>
              {m.sender === 'bot' && <div className="avatar">GC</div>}
              <div className={`bubble ${m.sender}`}>
                <div>{m.text}</div>

                {m.canConfirm && m.requestedSlot && (
                  <div style={{ marginTop: 10 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={bookingLoading}
                      onClick={() => handleConfirmBooking(m.requestedSlot)}
                    >
                      {bookingLoading
                        ? 'Booking...'
                        : `Confirm ${m.requestedSlot.date} · ${m.requestedSlot.label}`}
                    </button>
                  </div>
                )}

                {m.alternatives?.length > 0 && (
                  <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {m.alternatives.map((alt) => (
                      <button
                        key={`${alt.date}-${alt.time}`}
                        type="button"
                        className="btn btn-soft btn-sm"
                        onClick={() => {
                          setPendingSlot(alt);
                          setSelectedDate(alt.date);
                          setFeedback({
                            type: 'warn',
                            text: `Selected ${alt.date} at ${alt.label}. Click Confirm Slot on the right to lock it in.`,
                          });
                        }}
                      >
                        {alt.date} · {alt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {chatLoading && (
            <div className="bubble-row bot">
              <div className="avatar">GC</div>
              <div className="bubble bot">Checking schedule...</div>
            </div>
          )}
        </div>

        <div className="quick-prompts">
          {['Book tomorrow at 4 PM', 'Today at 3 PM', 'Saturday at 11 AM', 'Sunday at 10 AM'].map(
            (sample) => (
              <button
                key={sample}
                type="button"
                className="prompt-chip"
                onClick={() => handleSendChat(sample)}
              >
                {sample}
              </button>
            )
          )}
        </div>

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            handleSendChat();
          }}
        >
          <input
            type="text"
            placeholder='Type a request, e.g. "Book tomorrow at 4 PM"'
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
          />
          <button type="submit" className="btn btn-dark" disabled={chatLoading}>
            Send
          </button>
        </form>

        {feedback && <div className={`notice ${feedback.type}`}>{feedback.text}</div>}
      </section>

      {/* Right: Live slots + Manage existing appointment */}
      <div className="stack">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Available Times</h2>
            <span className="panel-sub">IST · 30 min</span>
          </div>

          <label className="field-label" htmlFor="slot-date">Choose Date</label>
          <input
            id="slot-date"
            type="date"
            value={selectedDate}
            onClick={(e) => { try { e.target.showPicker?.(); } catch {} }}
            onChange={(e) => {
              setSelectedDate(e.target.value);
              setPendingSlot(null);
            }}
          />

          {slotsLoading ? (
            <p className="panel-sub" style={{ marginTop: 12 }}>Loading time slots...</p>
          ) : slotsData.closedReason ? (
            <div className="notice warn">{slotsData.closedReason}</div>
          ) : slotsData.slots.length === 0 ? (
            <div className="empty-box">No open slots on this date.</div>
          ) : (
            <div className="slots-grid">
              {slotsData.slots.map((slot) => {
                const isPicked =
                  pendingSlot &&
                  pendingSlot.date === selectedDate &&
                  pendingSlot.time === slot.time;
                return (
                  <button
                    key={slot.time}
                    type="button"
                    disabled={!slot.available}
                    className={`slot-tile ${
                      !slot.available ? 'taken' : isPicked ? 'picked' : 'open'
                    }`}
                    onClick={() =>
                      setPendingSlot({
                        date: selectedDate,
                        time: slot.time,
                        label: slot.label,
                      })
                    }
                  >
                    {slot.label}
                  </button>
                );
              })}
            </div>
          )}

          {pendingSlot && (
            <div className="confirm-strip">
              <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                {service} · {pendingSlot.date} at {pendingSlot.label}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={bookingLoading}
                onClick={() => handleConfirmBooking(pendingSlot)}
              >
                {bookingLoading ? 'Saving...' : 'Confirm Slot'}
              </button>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Manage Appointment</h2>
            <span className="panel-sub">Reschedule or cancel</span>
          </div>

          <form className="composer" onSubmit={handleLookupBooking}>
            <input
              type="text"
              placeholder="Booking reference (e.g. BK-1001)"
              value={lookupRef}
              onChange={(e) => setLookupRef(e.target.value)}
            />
            <button type="submit" className="btn btn-soft" disabled={manageLoading}>
              Look Up
            </button>
          </form>

          {manageMsg && <div className={`notice ${manageMsg.type}`}>{manageMsg.text}</div>}

          {managedBooking && (
            <div className="ticket">
              <div className="ticket-top">
                <span className="ref-code">{managedBooking.reference}</span>
                <span className={`badge badge-${managedBooking.status}`}>
                  {managedBooking.status}
                </span>
              </div>
              <div style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', marginBottom: 12 }}>
                <strong style={{ color: 'var(--ink)' }}>{managedBooking.customerName}</strong> ·{' '}
                {managedBooking.service}
                <br />
                {managedBooking.date} at {managedBooking.timeLabel} IST
              </div>

              {managedBooking.status !== 'Cancelled' && (
                <>
                  {!managedBooking.rescheduled ? (
                    <div className="row-2" style={{ marginBottom: 10 }}>
                      <div>
                        <label className="field-label">New Date</label>
                        <input
                          type="date"
                          value={newDate}
                          onClick={(e) => { try { e.target.showPicker?.(); } catch {} }}
                          onChange={(e) => setNewDate(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="field-label">New Time</label>
                        <select value={newTime} onChange={(e) => setNewTime(e.target.value)}>
                          {[
                            { value: '09:00', label: '9:00 AM' },
                            { value: '09:30', label: '9:30 AM' },
                            { value: '10:00', label: '10:00 AM' },
                            { value: '10:30', label: '10:30 AM' },
                            { value: '11:00', label: '11:00 AM' },
                            { value: '11:30', label: '11:30 AM' },
                            { value: '12:00', label: '12:00 PM' },
                            { value: '12:30', label: '12:30 PM' },
                            { value: '13:00', label: '1:00 PM' },
                            { value: '13:30', label: '1:30 PM' },
                            { value: '14:00', label: '2:00 PM' },
                            { value: '14:30', label: '2:30 PM' },
                            { value: '15:00', label: '3:00 PM' },
                            { value: '15:30', label: '3:30 PM' },
                            { value: '16:00', label: '4:00 PM' },
                            { value: '16:30', label: '4:30 PM' },
                          ].map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="panel-sub" style={{ marginBottom: 10 }}>
                      This appointment has already been rescheduled once.
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {!managedBooking.rescheduled && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={manageLoading}
                        onClick={() => handleRescheduleBooking()}
                      >
                        Reschedule
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={manageLoading}
                      onClick={handleCancelBooking}
                    >
                      Cancel Booking
                    </button>
                  </div>

                  {rescheduleAlts.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div className="panel-sub" style={{ marginBottom: 6 }}>
                        Pick an open slot instead:
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {rescheduleAlts.map((alt) => (
                          <button
                            key={`${alt.date}-${alt.time}`}
                            type="button"
                            className="btn btn-soft btn-sm"
                            onClick={() => handleRescheduleBooking(alt.date, alt.time)}
                          >
                            {alt.date} · {alt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
