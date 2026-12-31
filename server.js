import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { DatabaseSync } from 'node:sqlite';

// ==========================================
// 1. EASY SETTINGS (Change these anytime!)
// ==========================================
const PORT = process.env.PORT || 3001;
const BUSINESS_NAME = 'GlowCare Studio';
const ADMIN_PASSWORD = 'admin123'; // Secret password for Owner Desk
const SERVICES = ['Haircut', 'Beard Trim', 'Facial Cleanup', 'Hair Spa'];
const OPEN_HOUR = 9;   // 9:00 AM IST
const CLOSE_HOUR = 17; // 5:00 PM IST (last 30-min slot starts at 4:30 PM)
const SLOT_MINUTES = 30;

// ==========================================
// 2. DATABASE SETUP (Local SQLite File)
// ==========================================
const db = new DatabaseSync('bookings.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference TEXT UNIQUE NOT NULL,
    customer_name TEXT NOT NULL,
    service TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Confirmed',
    created_at TEXT NOT NULL
  );

  -- Database safety rule: two active bookings can never take the same date + time
  CREATE UNIQUE INDEX IF NOT EXISTS idx_active_slot
  ON bookings(date, time)
  WHERE status != 'Cancelled';

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Seed default admin password & secret tap count if not set yet
db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('admin_password', ?)`).run(
  ADMIN_PASSWORD
);
db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('admin_taps', '5')`).run();

// Add rescheduled column safely if upgrading an existing bookings.db
try {
  db.exec(`ALTER TABLE bookings ADD COLUMN rescheduled INTEGER NOT NULL DEFAULT 0`);
} catch {
  // Column already exists
}

// ==========================================
// 3. IST DATE, TIME & SLOT HELPERS
// ==========================================
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

function getNowIST() {
  const ist = new Date(Date.now() + IST_OFFSET_MS);
  const dateStr = ist.toISOString().slice(0, 10);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return { dateStr, mins };
}

function parseDateParts(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return { dt, dayOfWeek: dt.getUTCDay() }; // 0 = Sunday, 6 = Saturday
}

function addDays(dateStr, days) {
  const parsed = parseDateParts(dateStr);
  if (!parsed) return dateStr;
  const next = new Date(parsed.dt.getTime() + days * 86400000);
  return next.toISOString().slice(0, 10);
}

function timeToMinutes(timeStr) {
  if (!/^\d{2}:\d{2}$/.test(timeStr || '')) return null;
  const [hh, mm] = timeStr.split(':').map(Number);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function minutesToTime(totalMins) {
  const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatTimeLabel(timeStr) {
  const mins = timeToMinutes(timeStr);
  if (mins === null) return timeStr;
  const hh24 = Math.floor(mins / 60);
  const mm = String(mins % 60).padStart(2, '0');
  const period = hh24 >= 12 ? 'PM' : 'AM';
  const hh12 = hh24 % 12 || 12;
  return `${hh12}:${mm} ${period}`;
}

function getAllWorkingSlots() {
  const slots = [];
  for (let m = OPEN_HOUR * 60; m <= CLOSE_HOUR * 60 - SLOT_MINUTES; m += SLOT_MINUTES) {
    const time = minutesToTime(m);
    slots.push({ time, label: formatTimeLabel(time), mins: m });
  }
  return slots;
}

function formatBookingRow(row) {
  return {
    id: row.id,
    reference: row.reference,
    customerName: row.customer_name,
    service: row.service,
    date: row.date,
    time: row.time,
    timeLabel: formatTimeLabel(row.time),
    status: row.status,
    rescheduled: Boolean(row.rescheduled),
    createdAt: row.created_at,
  };
}

function isSlotTaken(dateStr, timeStr, excludeReference = null) {
  const existing = db
    .prepare(
      `SELECT reference FROM bookings
       WHERE date = ? AND time = ? AND status != 'Cancelled'`
    )
    .get(dateStr, timeStr);
  if (!existing) return false;
  if (excludeReference && existing.reference === excludeReference) return false;
  return true;
}

// ==========================================
// 4. BOOKING VALIDATION & ALTERNATIVES
// ==========================================
function validateSlot(dateStr, timeStr, excludeReference = null) {
  const parsedDate = parseDateParts(dateStr);
  if (!parsedDate) {
    return { valid: false, reason: 'Please enter a valid date (YYYY-MM-DD).' };
  }

  const now = getNowIST();
  if (dateStr < now.dateStr) {
    return { valid: false, reason: `Cannot book in the past (${dateStr} has already passed).` };
  }

  if (parsedDate.dayOfWeek === 0) {
    return { valid: false, reason: `${dateStr} is a Sunday. We are closed on Sundays (open Mon–Sat).` };
  }

  const mins = timeToMinutes(timeStr);
  if (mins === null) {
    return { valid: false, reason: 'Please enter a valid time (HH:MM).' };
  }

  if (mins < OPEN_HOUR * 60 || mins > CLOSE_HOUR * 60 - SLOT_MINUTES) {
    return {
      valid: false,
      reason: `${formatTimeLabel(timeStr)} is outside working hours (9:00 AM – 5:00 PM IST, last slot 4:30 PM).`,
    };
  }

  if (mins % SLOT_MINUTES !== 0) {
    return {
      valid: false,
      reason: `${formatTimeLabel(timeStr)} is not a 30-minute slot (slots start at :00 or :30).`,
    };
  }

  if (dateStr === now.dateStr && mins <= now.mins) {
    return {
      valid: false,
      reason: `${formatTimeLabel(timeStr)} today has already passed in IST.`,
    };
  }

  if (isSlotTaken(dateStr, timeStr, excludeReference)) {
    return {
      valid: false,
      reason: `${dateStr} at ${formatTimeLabel(timeStr)} is already booked.`,
    };
  }

  return { valid: true };
}

function findAlternatives(startDateStr, preferredTimeStr = null, limit = 5, excludeRef = null) {
  const now = getNowIST();
  const safeStart = startDateStr && startDateStr >= now.dateStr ? startDateStr : now.dateStr;
  const preferredMins = timeToMinutes(preferredTimeStr) ?? OPEN_HOUR * 60;
  const allSlots = getAllWorkingSlots();
  const suggestions = [];

  for (let offset = 0; offset < 14 && suggestions.length < limit; offset++) {
    const candidateDate = addDays(safeStart, offset);
    const parsed = parseDateParts(candidateDate);
    if (!parsed || parsed.dayOfWeek === 0) continue; // skip Sundays

    const bookedRows = db
      .prepare(`SELECT time, reference FROM bookings WHERE date = ? AND status != 'Cancelled'`)
      .all(candidateDate);
    const bookedSet = new Set(
      bookedRows.filter((r) => r.reference !== excludeRef).map((r) => r.time)
    );

    // Filter to open, non-past slots
    const freeSlots = allSlots.filter((s) => {
      if (candidateDate === now.dateStr && s.mins <= now.mins) return false;
      return !bookedSet.has(s.time);
    });

    // On the first requested day, sort by closeness to the requested time
    if (offset === 0 && preferredTimeStr) {
      freeSlots.sort((a, b) => Math.abs(a.mins - preferredMins) - Math.abs(b.mins - preferredMins));
    }

    for (const slot of freeSlots) {
      if (suggestions.length >= limit) break;
      suggestions.push({ date: candidateDate, time: slot.time, label: slot.label });
    }
  }

  return suggestions;
}

// ==========================================
// 5. SMART NATURAL-LANGUAGE CHAT PARSER
// ==========================================
function normalizeIrregularEnglish(rawText) {
  return (rawText || '')
    .toLowerCase()
    .replace(/a\.m\./g, 'am')
    .replace(/p\.m\./g, 'pm')
    .replace(/[,;!?]+/g, ' ')
    .replace(/\b(tommorow|tomorow|tomoro|tomarrow|tmrw|tmr|2moro|2mrw)\b/g, 'tomorrow')
    .replace(/\b(todat|tday|2day)\b/g, 'today')
    .replace(/\b(yest|yestrday)\b/g, 'yesterday')
    .replace(/\bnxt\b/g, 'next')
    .replace(/\b(mrng|morn|mornin)\b/g, 'morning')
    .replace(/\b(aftnoon|aftrnoon)\b/g, 'afternoon')
    .replace(/\b(evng|eve|evning)\b/g, 'evening')
    .replace(/\b(mnday|mon)\b/g, 'monday')
    .replace(/\b(tuseday|tues|tue)\b/g, 'tuesday')
    .replace(/\b(wednsday|wednesdy|wed)\b/g, 'wednesday')
    .replace(/\b(thrusday|thursdy|thurs|thur|thu)\b/g, 'thursday')
    .replace(/\b(fridy|fri)\b/g, 'friday')
    .replace(/\b(saturdy|sat)\b/g, 'saturday')
    .replace(/\b(sundy|sun)\b/g, 'sunday')
    .replace(/\s+/g, ' ')
    .trim();
}

function getNthWeekdayOfMonth(year, monthIndex, targetDow, ordinal) {
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const matches = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(Date.UTC(year, monthIndex, d));
    if (dt.getUTCDay() === targetDow) {
      matches.push(dt.toISOString().slice(0, 10));
    }
  }
  if (!matches.length) return null;
  if (ordinal === -1) return matches[matches.length - 1];
  return matches[ordinal - 1] || matches[matches.length - 1];
}

function parseChatMessage(rawText) {
  const text = normalizeIrregularEnglish(rawText);
  const now = getNowIST();
  let dateStr = null;
  let explicitDateFound = false;

  // 1) Parse time first so numbers like "4 pm" or "4.30" aren't confused with day numbers
  let timeStr = null;
  let textWithoutTime = text;

  const amPmMatch = text.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/);
  if (amPmMatch) {
    let hh = Number(amPmMatch[1]);
    const mm = Number(amPmMatch[2] || 0);
    const meridiem = amPmMatch[3];
    if (hh >= 1 && hh <= 12 && mm >= 0 && mm <= 59) {
      if (meridiem === 'pm' && hh !== 12) hh += 12;
      if (meridiem === 'am' && hh === 12) hh = 0;
      timeStr = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      textWithoutTime = text.replace(amPmMatch[0], ' ');
    }
  } else if (/\bhalf\s+past\s+(\d{1,2})\b/.test(text)) {
    const hp = text.match(/\bhalf\s+past\s+(\d{1,2})\b/);
    let hh = Number(hp[1]);
    if (hh >= 1 && hh <= 7) hh += 12;
    if (hh >= 0 && hh <= 23) {
      timeStr = `${String(hh).padStart(2, '0')}:30`;
      textWithoutTime = text.replace(hp[0], ' ');
    }
  } else if (/\b(noon|midday)\b/.test(text)) {
    timeStr = '12:00';
  } else {
    const hhmmMatch = text.match(/\b(\d{1,2})[:.](\d{2})\b/);
    if (hhmmMatch) {
      let hh = Number(hhmmMatch[1]);
      const mm = Number(hhmmMatch[2]);
      if (hh >= 1 && hh <= 7 && /\b(afternoon|evening)\b/.test(text)) hh += 12;
      if (hh >= 1 && hh <= 7 && !/\bmorning\b/.test(text)) hh += 12;
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        timeStr = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        textWithoutTime = text.replace(hhmmMatch[0], ' ');
      }
    } else {
      const hintHourMatch = text.match(/\b(?:at|around|by|morning|afternoon|evening)\s+(\d{1,2})\b/);
      if (hintHourMatch) {
        let hh = Number(hintHourMatch[1]);
        if (hh >= 1 && hh <= 8 && !/\bmorning\b/.test(text)) hh += 12;
        if (hh >= 0 && hh <= 23) {
          timeStr = `${String(hh).padStart(2, '0')}:00`;
          textWithoutTime = text.replace(hintHourMatch[0], ' ');
        }
      }
    }
  }

  // Time-of-day preference (when no exact clock hour is given)
  let period = null;
  if (/\bmorning\b/.test(text)) period = 'morning';
  else if (/\bafternoon\b/.test(text)) period = 'afternoon';
  else if (/\bevening\b/.test(text)) period = 'evening';

  // 2) Relative dates ("today", "tomorrow", "after 3 days", "next week")
  if (/\bday after tomorrow\b/.test(text)) {
    dateStr = addDays(now.dateStr, 2);
    explicitDateFound = true;
  } else if (/\b(?:in|after)\s+(\d{1,2})\s+days?\b/.test(text)) {
    const m = text.match(/\b(?:in|after)\s+(\d{1,2})\s+days?\b/);
    dateStr = addDays(now.dateStr, Number(m[1]));
    explicitDateFound = true;
  } else if (/\btomorrow\b/.test(text)) {
    dateStr = addDays(now.dateStr, 1);
    explicitDateFound = true;
  } else if (/\btoday\b/.test(text)) {
    dateStr = now.dateStr;
    explicitDateFound = true;
  } else if (/\byesterday\b/.test(text)) {
    dateStr = addDays(now.dateStr, -1);
    explicitDateFound = true;
  } else if (/\bnext week\b/.test(text) && !/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.test(text)) {
    dateStr = addDays(now.dateStr, 7);
    explicitDateFound = true;
  }

  // 3) Explicit numeric dates: YYYY-MM-DD or DD/MM/YYYY
  if (!explicitDateFound) {
    const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      dateStr = isoMatch[1];
      explicitDateFound = true;
    }
  }
  if (!explicitDateFound) {
    const dmyMatch = text.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/);
    if (dmyMatch) {
      dateStr = `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
      explicitDateFound = true;
    }
  }

  // 4) Month name handling: supports "1st week thursday may 2027", "5th may 2027", "may 2027"
  const months = [
    ['january', 'jan'],
    ['february', 'feb'],
    ['march', 'mar'],
    ['april', 'apr'],
    ['may'],
    ['june', 'jun'],
    ['july', 'jul'],
    ['august', 'aug'],
    ['september', 'sept', 'sep'],
    ['october', 'oct'],
    ['november', 'nov'],
    ['december', 'dec'],
  ];
  let monthIndex = -1;
  for (let i = 0; i < months.length; i++) {
    if (months[i].some((name) => new RegExp(`\\b${name}\\b`).test(textWithoutTime))) {
      monthIndex = i;
      break;
    }
  }

  const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const weekdayIndex = weekdays.findIndex((w) => new RegExp(`\\b${w}\\b`).test(textWithoutTime));

  if (!explicitDateFound && monthIndex !== -1) {
    const yearMatch = textWithoutTime.match(/\b(20\d{2})\b/);
    const currentYear = Number(now.dateStr.slice(0, 4));
    const currentMonth = Number(now.dateStr.slice(5, 7)) - 1;
    let year = yearMatch ? Number(yearMatch[1]) : currentYear;
    if (!yearMatch && monthIndex < currentMonth) year += 1;

    if (weekdayIndex !== -1) {
      // e.g. "1st week, thursday, may, 2027" or "last friday of may"
      let ordinal = 1;
      if (/\b(1st|first)\b/.test(textWithoutTime)) ordinal = 1;
      else if (/\b(2nd|second)\b/.test(textWithoutTime)) ordinal = 2;
      else if (/\b(3rd|third)\b/.test(textWithoutTime)) ordinal = 3;
      else if (/\b(4th|fourth)\b/.test(textWithoutTime)) ordinal = 4;
      else if (/\b(5th|fifth)\b/.test(textWithoutTime)) ordinal = 5;
      else if (/\blast\b/.test(textWithoutTime)) ordinal = -1;

      dateStr = getNthWeekdayOfMonth(year, monthIndex, weekdayIndex, ordinal);
      explicitDateFound = Boolean(dateStr);
    } else {
      // Check for day-of-month number (ignoring year like 2027)
      const cleaned = textWithoutTime.replace(/\b20\d{2}\b/g, ' ');
      const dayMatch = cleaned.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
      if (dayMatch) {
        const dd = String(dayMatch[1]).padStart(2, '0');
        const mm = String(monthIndex + 1).padStart(2, '0');
        dateStr = `${year}-${mm}-${dd}`;
        explicitDateFound = true;
      } else {
        // Month + year only (e.g. "may 2027"): start on 1st (or today if current month)
        const mm = String(monthIndex + 1).padStart(2, '0');
        const firstOfMonth = `${year}-${mm}-01`;
        dateStr = firstOfMonth < now.dateStr && year === currentYear && monthIndex === currentMonth
          ? now.dateStr
          : firstOfMonth;
        explicitDateFound = true;
      }
    }
  }

  // 5) Weekday alone (e.g. "thursday", "next monday", "this sat")
  if (!explicitDateFound && weekdayIndex !== -1) {
    const todayDow = parseDateParts(now.dateStr).dayOfWeek;
    let diff = (weekdayIndex - todayDow + 7) % 7;
    if (diff === 0 && /\bnext\b/.test(text)) diff = 7;
    else if (/\bnext\b/.test(text) && diff < 7) diff += 7;
    dateStr = addDays(now.dateStr, diff);
    explicitDateFound = true;
  }

  return { dateStr, timeStr, period, explicitDateFound };
}

// ==========================================
// 6. EXPRESS APP & API ROUTES ("The Waiter")
// ==========================================
const app = express();
app.use(cors());
app.use(express.json());

// Admin login check (reads saved password from SQLite settings)
app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'admin_password'`).get();
  const savedPassword = row ? row.value : ADMIN_PASSWORD;

  if (password !== savedPassword) {
    return res.status(401).json({ error: 'Incorrect password. Please try again.' });
  }
  res.json({ ok: true });
});

// Change admin password (saved permanently in SQLite settings)
app.patch('/api/admin/password', (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const row = db.prepare(`SELECT value FROM settings WHERE key = 'admin_password'`).get();
  const savedPassword = row ? row.value : ADMIN_PASSWORD;

  if (!currentPassword || currentPassword !== savedPassword) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  if (!newPassword || newPassword.trim().length < 4) {
    return res.status(400).json({ error: 'New password must be at least 4 characters.' });
  }

  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_password', ?)`).run(
    newPassword.trim()
  );
  res.json({ ok: true, message: 'Admin password updated successfully!' });
});

// Change how many taps open the secret admin login (1 to 15)
app.patch('/api/admin/taps', (req, res) => {
  const taps = Number(req.body?.taps);
  if (!Number.isInteger(taps) || taps < 1 || taps > 15) {
    return res.status(400).json({ error: 'Taps must be a whole number between 1 and 15.' });
  }

  db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_taps', ?)`).run(
    String(taps)
  );
  res.json({ ok: true, adminTaps: taps });
});

// Business info & services
app.get('/api/info', (req, res) => {
  const tapsRow = db.prepare(`SELECT value FROM settings WHERE key = 'admin_taps'`).get();
  const adminTaps = tapsRow ? Number(tapsRow.value) || 5 : 5;

  res.json({
    businessName: BUSINESS_NAME,
    hoursLabel: 'Mon–Sat, 9:00 AM – 5:00 PM IST (30-min slots)',
    services: SERVICES,
    adminTaps,
  });
});

// Get available slots for a date
app.get('/api/slots', (req, res) => {
  const dateStr = req.query.date || getNowIST().dateStr;
  const parsed = parseDateParts(dateStr);
  if (!parsed) {
    return res.status(400).json({ error: 'Invalid date format. Use YYYY-MM-DD.' });
  }

  const now = getNowIST();
  if (dateStr < now.dateStr) {
    return res.json({ date: dateStr, slots: [], closedReason: 'Past dates cannot be booked.' });
  }
  if (parsed.dayOfWeek === 0) {
    return res.json({
      date: dateStr,
      slots: [],
      closedReason: 'Closed on Sundays. Please pick Monday–Saturday.',
    });
  }

  const bookedRows = db
    .prepare(`SELECT time FROM bookings WHERE date = ? AND status != 'Cancelled'`)
    .all(dateStr);
  const bookedSet = new Set(bookedRows.map((r) => r.time));

  const slots = getAllWorkingSlots().map((s) => {
    const isPastToday = dateStr === now.dateStr && s.mins <= now.mins;
    const isBooked = bookedSet.has(s.time);
    return {
      time: s.time,
      label: s.label,
      available: !isPastToday && !isBooked,
    };
  });

  res.json({ date: dateStr, slots, closedReason: '' });
});

// Natural-language chat endpoint
app.post('/api/chat', (req, res) => {
  const { message, service } = req.body || {};
  if (!message || !message.trim()) {
    return res.status(400).json({ reply: 'Please type a message first.' });
  }

  const { dateStr, timeStr, period, explicitDateFound } = parseChatMessage(message);
  const now = getNowIST();

  // Case 1: User didn't mention a date or time (maybe just "morning", "free slots", or greeting)
  if (!explicitDateFound && !timeStr) {
    let slots = findAlternatives(now.dateStr, null, 10);
    if (period) {
      const filtered = slots.filter((s) => {
        const m = timeToMinutes(s.time);
        if (period === 'morning') return m < 720;
        if (period === 'afternoon') return m >= 720 && m < 930;
        return m >= 930;
      });
      if (filtered.length) slots = filtered;
    }
    return res.json({
      reply: period
        ? `Here are upcoming ${period} slots available:`
        : 'Here are the next available slots! You can also type things like "Book tomorrow 4.30 pm" or "1st Thursday May 2027":',
      canConfirm: false,
      alternatives: slots.slice(0, 6),
    });
  }

  const targetDate = dateStr || now.dateStr;

  // Case 2: User mentioned a date (e.g., "1st week thursday may 2027" or "Saturday morning") without a specific hour
  if (targetDate && !timeStr) {
    const parsed = parseDateParts(targetDate);
    if (!parsed) {
      return res.json({ reply: 'I could not read that date. Try "tomorrow", "5 May 2027", or "YYYY-MM-DD".', canConfirm: false });
    }
    if (targetDate < now.dateStr || parsed.dayOfWeek === 0) {
      const reason =
        parsed.dayOfWeek === 0
          ? `${targetDate} is a Sunday, and we are closed on Sundays.`
          : `${targetDate} is in the past.`;
      return res.json({
        date: targetDate,
        reply: `${reason} Here are the next available slots:`,
        canConfirm: false,
        alternatives: findAlternatives(now.dateStr, null, 6),
      });
    }

    let free = findAlternatives(targetDate, null, 16).filter((s) => s.date === targetDate);
    if (period && free.length) {
      const byPeriod = free.filter((s) => {
        const m = timeToMinutes(s.time);
        if (period === 'morning') return m < 720;
        if (period === 'afternoon') return m >= 720 && m < 930;
        return m >= 930;
      });
      if (byPeriod.length) free = byPeriod;
    }
    return res.json({
      date: targetDate,
      reply:
        free.length > 0
          ? `Here are available${period ? ` ${period}` : ''} slots on ${targetDate}. Click one to select it:`
          : `All slots on ${targetDate} are booked. Here are the next open slots:`,
      canConfirm: false,
      alternatives: free.length > 0 ? free : findAlternatives(addDays(targetDate, 1), null, 6),
    });
  }

  // Case 3: Both date and time provided -> validate on backend
  const check = validateSlot(targetDate, timeStr);
  if (!check.valid) {
    return res.json({
      date: targetDate,
      reply: `${check.reason} Here are some available alternatives:`,
      canConfirm: false,
      alternatives: findAlternatives(targetDate, timeStr, 5),
    });
  }

  const label = formatTimeLabel(timeStr);
  return res.json({
    date: targetDate,
    reply: `Good news! ${targetDate} at ${label} IST is available for ${service || 'your appointment'}. Click Confirm below to save it.`,
    canConfirm: true,
    requestedSlot: { date: targetDate, time: timeStr, label },
    alternatives: [],
  });
});

// Create booking (validates on backend + writes to SQLite)
app.post('/api/bookings', (req, res) => {
  const { customerName, service, date, time } = req.body || {};

  if (!customerName || !customerName.trim()) {
    return res.status(400).json({ error: 'Customer name is required.' });
  }
  if (!SERVICES.includes(service)) {
    return res.status(400).json({ error: 'Please select a valid service.' });
  }

  const check = validateSlot(date, time);
  if (!check.valid) {
    return res.status(409).json({
      error: check.reason,
      alternatives: findAlternatives(date, time, 5),
    });
  }

  try {
    db.exec('BEGIN IMMEDIATE');
    const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) AS maxId FROM bookings').get();
    const reference = `BK-${1001 + maxRow.maxId}`;
    const createdAt = new Date().toISOString();

    const result = db
      .prepare(
        `INSERT INTO bookings (reference, customer_name, service, date, time, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'Confirmed', ?)`
      )
      .run(reference, customerName.trim(), service, date, time, createdAt);

    const saved = db.prepare('SELECT * FROM bookings WHERE id = ?').get(result.lastInsertRowid);
    db.exec('COMMIT');

    return res.status(201).json({ booking: formatBookingRow(saved) });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch { }
    return res.status(409).json({
      error: 'That slot was just booked by someone else. Please pick another time.',
      alternatives: findAlternatives(date, time, 5),
    });
  }
});

// List all bookings + summary counts for Admin Dashboard
app.get('/api/bookings', (req, res) => {
  const { search = '', date = '', status = '' } = req.query;
  const allRows = db.prepare('SELECT * FROM bookings ORDER BY date ASC, time ASC').all();
  const now = getNowIST();

  // Stats across ALL bookings
  const stats = {
    total: allRows.length,
    upcoming: allRows.filter(
      (b) =>
        b.status === 'Confirmed' &&
        (b.date > now.dateStr || (b.date === now.dateStr && timeToMinutes(b.time) > now.mins))
    ).length,
    cancelled: allRows.filter((b) => b.status === 'Cancelled').length,
  };

  // Filtered list for table
  const q = search.trim().toLowerCase();
  const filtered = allRows
    .filter((b) => {
      if (date && b.date !== date) return false;
      if (status && status !== 'All' && b.status !== status) return false;
      if (q) {
        const hay = `${b.reference} ${b.customer_name} ${b.service}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map(formatBookingRow);

  res.json({ bookings: filtered, stats });
});

// Lookup single booking by reference
app.get('/api/bookings/:reference', (req, res) => {
  const ref = (req.params.reference || '').trim().toUpperCase();
  const row = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(ref);
  if (!row) {
    return res.status(404).json({ error: `No booking found with reference "${ref}".` });
  }
  res.json({ booking: formatBookingRow(row) });
});

// Reschedule booking (preserves original booking if new slot is invalid/unavailable)
app.patch('/api/bookings/:reference/reschedule', (req, res) => {
  const ref = (req.params.reference || '').trim().toUpperCase();
  const { date, time } = req.body || {};

  const existing = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(ref);
  if (!existing) {
    return res.status(404).json({ error: `Booking "${ref}" not found.` });
  }
  if (existing.status === 'Cancelled') {
    return res.status(400).json({ error: 'Cannot reschedule a cancelled booking.' });
  }
  if (existing.rescheduled) {
    return res.status(400).json({ error: 'This booking has already been rescheduled once.' });
  }
  if (existing.date === date && existing.time === time) {
    return res.status(400).json({ error: 'Please choose a different date or time to reschedule.' });
  }

  const check = validateSlot(date, time, ref);
  if (!check.valid) {
    return res.status(409).json({
      error: check.reason,
      alternatives: findAlternatives(date, time, 5, ref),
    });
  }

  db.prepare('UPDATE bookings SET date = ?, time = ?, rescheduled = 1 WHERE reference = ?').run(
    date,
    time,
    ref
  );
  const updated = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(ref);
  res.json({ booking: formatBookingRow(updated) });
});

// Cancel booking (frees the slot immediately)
app.patch('/api/bookings/:reference/cancel', (req, res) => {
  const ref = (req.params.reference || '').trim().toUpperCase();
  const existing = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(ref);
  if (!existing) {
    return res.status(404).json({ error: `Booking "${ref}" not found.` });
  }
  if (existing.status === 'Cancelled') {
    return res.status(400).json({ error: 'This booking is already cancelled.' });
  }

  db.prepare(`UPDATE bookings SET status = 'Cancelled' WHERE reference = ?`).run(ref);
  const updated = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(ref);
  res.json({ booking: formatBookingRow(updated) });
});

// Admin status update
app.patch('/api/bookings/:reference/status', (req, res) => {
  const ref = (req.params.reference || '').trim().toUpperCase();
  const { status } = req.body || {};
  const allowed = ['Confirmed', 'Completed', 'Cancelled'];

  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid status.' });
  }

  const existing = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(ref);
  if (!existing) {
    return res.status(404).json({ error: `Booking "${ref}" not found.` });
  }

  // If moving from Cancelled back to active, make sure nobody else took that slot
  if (existing.status === 'Cancelled' && status !== 'Cancelled') {
    if (isSlotTaken(existing.date, existing.time, ref)) {
      return res.status(409).json({
        error: `Cannot re-confirm: ${existing.date} at ${formatTimeLabel(existing.time)} was already booked by another customer.`,
      });
    }
  }

  db.prepare('UPDATE bookings SET status = ? WHERE reference = ?').run(status, ref);
  const updated = db.prepare('SELECT * FROM bookings WHERE reference = ?').get(ref);
  res.json({ booking: formatBookingRow(updated) });
});

// Admin permanent delete booking from history
app.delete('/api/bookings/:reference', (req, res) => {
  const ref = (req.params.reference || '').trim().toUpperCase();
  const result = db.prepare('DELETE FROM bookings WHERE reference = ?').run(ref);
  if (result.changes === 0) {
    return res.status(404).json({ error: `Booking "${ref}" not found.` });
  }
  res.json({ ok: true, deleted: ref });
});

// Serve the built React frontend (dist/) when deployed
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`${BUSINESS_NAME} API running at http://localhost:${PORT}`);
});
