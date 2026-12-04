import { db, SHEET_API_URL } from './firebase-config.js';
import { hashPassword } from './auth.js';
import { doc, getDoc, updateDoc, collection, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const currentUsername = localStorage.getItem("currentUser");
if (!currentUsername) window.location.href = "index.html";

let allStudents = [];
let allTopicsList = [];

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeJsStr(str) {
  return String(str ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
}

function escapeCsvCell(val) {
  let str = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function formatThaiDateTime(isoStr) {
  if (!isoStr) return "-";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("th-TH", {
    day: "numeric",
    month: "short",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }) + " น.";
}

function formatDuration(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  if (sec === 0) return "0 นาที";
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  const parts = [];
  if (hrs > 0) parts.push(`${hrs} ชม.`);
  if (mins > 0) parts.push(`${mins} นาที`);
  if (hrs === 0 && remSec > 0) parts.push(`${remSec} วิ`);
  return parts.join(" ");
}

function isStudentOnline(student) {
  const refTime = student.lastActiveAt || student.lastLogin;
  if (!refTime) return false;
  const diffMs = Date.now() - new Date(refTime).getTime();
  return diffMs >= 0 && diffMs <= 2 * 60 * 1000;
}

function setTextSafe(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

async function initTeacherPage() {
  if (!currentUsername) return;
  try {
    const snap = await getDoc(doc(db, "users", currentUsername));
    if (!snap.exists() || snap.data().role !== "teacher") {
      alert("ไม่มีสิทธิ์เข้าถึงหน้านี้");
      window.location.href = "index.html";
      return;
    }

    onSnapshot(query(collection(db, "users"), where("role", "==", "student")), (querySnap) => {
      allStudents = [];
      querySnap.forEach(d => allStudents.push(d.data()));
      renderTeacherTable();
    });

    await loadTopicsForTeacher();
  } catch (err) {
    console.error("ตรวจสอบสิทธิ์ไม่สำเร็จ:", err);
    alert("เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล");
  }
}

async function loadTopicsForTeacher() {
  try {
    const res = await fetch(SHEET_API_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const chapters = await res.json();
    allTopicsList = Array.isArray(chapters)
      ? chapters.flatMap(ch => (Array.isArray(ch.topics) ? ch.topics : []))
      : [];
    renderTeacherTable();
  } catch (err) {
    console.error("Sheet load error:", err);
  }
}

function getFilteredStudents() {
  const filterEl = document.getElementById('class-filter');
  const filter = filterEl ? filterEl.value : "all";
  const keyword = (document.getElementById('search-student')?.value || "").trim().toLowerCase();

  let list = [...allStudents];
  if (filter !== "all") {
    list = list.filter(s => s.classGroup === filter);
  }
  if (keyword) {
    list = list.filter(s =>
      (s.firstName || "").toLowerCase().includes(keyword) ||
      (s.lastName || "").toLowerCase().includes(keyword) ||
      (s.displayName || "").toLowerCase().includes(keyword) ||
      (s.username || "").toLowerCase().includes(keyword)
    );
  }
  list.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  return list;
}

window.renderTeacherTable = function() {
  const tbody = document.getElementById('teacher-table-body');
  if (!tbody) return;

  const list = getFilteredStudents();
  const totalTopics = allTopicsList.length;

  let completedAllCount = 0;
  let onlineCount = 0;
  let sumScores = 0;

  list.forEach(s => {
    const progress = s.progress || {};
    const done = totalTopics > 0 ? allTopicsList.filter(t => progress[t.id]?.completed).length : 0;
    if (totalTopics > 0 && done >= totalTopics) completedAllCount++;
    if (isStudentOnline(s)) onlineCount++;
    sumScores += Number(s.totalScore) || 0;
  });

  setTextSafe('kpi-total-students', list.length);
  setTextSafe('kpi-online-students', onlineCount);
  setTextSafe('kpi-completed-all', completedAllCount);
  setTextSafe('kpi-avg-score', list.length > 0 ? (sumScores / list.length).toFixed(1) : "0");

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="11" style="text-align:center; padding:24px; color:#64748b;">ไม่พบข้อมูลนักเรียนในกลุ่มที่เลือก</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((s, idx) => {
    const progress = s.progress || {};
    const done = totalTopics > 0
      ? allTopicsList.filter(t => progress[t.id]?.completed).length
      : Object.values(progress).filter(p => p?.completed).length;
    const studiedOnly = totalTopics > 0
      ? allTopicsList.filter(t => !progress[t.id]?.completed && progress[t.id]?.studied).length
      : 0;
    const pct = totalTopics > 0 ? Math.round((done / totalTopics) * 100) : 0;

    const firstLoginStr = formatThaiDateTime(s.firstLogin || s.createdAt);
    const lastLoginStr = formatThaiDateTime(s.lastActiveAt || s.lastLogin);
    const durationStr = formatDuration(s.totalTimeSeconds);
    const onlineBadge = isStudentOnline(s)
      ? `<span class="badge badge-done" style="font-size:0.72rem; padding:2px 8px;">🟢 ออนไลน์</span>`
      : "";

    const safeUserJs = escapeJsStr(s.username);
    const medalClass = idx < 3 ? `rank-medal rank-${idx + 1}` : 'rank-medal';

    return `
      <tr>
        <td><span class="${medalClass}">${idx + 1}</span></td>
        <td>
          <strong>${escapeHtml(s.displayName)}</strong>
          ${onlineBadge ? `<div style="margin-top:4px;">${onlineBadge}</div>` : ""}
        </td>
        <td>
          ${escapeHtml(s.firstName)} ${escapeHtml(s.lastName)}
          <br><small style="color:#64748b;">User: ${escapeHtml(s.username)}</small>
        </td>
        <td><span class="badge badge-class">${escapeHtml(s.classGroup)}</span></td>
        <td style="white-space:nowrap; font-size:0.86rem;">${escapeHtml(firstLoginStr)}</td>
        <td style="white-space:nowrap; font-size:0.86rem;">${escapeHtml(lastLoginStr)}</td>
        <td style="white-space:nowrap;"><strong>${Number(s.loginCount) || 0}</strong> ครั้ง</td>
        <td style="white-space:nowrap; color:#0f172a; font-weight:600;">${escapeHtml(durationStr)}</td>
        <td style="min-width:140px;">
          <div style="display:flex; justify-content:space-between; font-size:0.84rem; margin-bottom:4px;">
            <strong>${pct}%</strong>
            <span style="color:#64748b;">ส่ง ${done}/${totalTopics} หน่วย</span>
          </div>
          <div style="background:#e2e8f0; border-radius:999px; height:8px; overflow:hidden;">
            <div style="background:#10b981; width:${pct}%; height:100%;"></div>
          </div>
          ${studiedOnly > 0 ? `<small style="color:#2563eb;">อ่านแล้วรอสอบ ${studiedOnly} หน่วย</small>` : ""}
        </td>
        <td><strong style="color:#2563eb; font-size:1.05rem;">${Number(s.totalScore) || 0}</strong></td>
        <td>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" onclick="viewStudentWork('${safeUserJs}')">ตรวจงาน</button>
            <button class="btn btn-outline btn-sm" onclick="adminResetPass('${safeUserJs}')">รีเซ็ตรหัส</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
};

window.exportScoresCSV = function() {
  const list = getFilteredStudents();
  if (list.length === 0) return alert("ไม่มีข้อมูลนักเรียนในกลุ่มที่เลือก");

  const filterName = document.getElementById('class-filter')?.value || "all";
  const topicHeaders = allTopicsList.map(t => escapeCsvCell(t.title));

  const headers = [
    "อันดับ", "Username", "ชื่อจริง", "นามสกุล", "Display Name", "กลุ่มเรียน",
    "เข้าสู่ระบบครั้งแรก", "เข้าใช้งานล่าสุด", "จำนวนครั้งที่เข้าใช้",
    "รวมเวลาอยู่ในระบบ", "รวมเวลา (นาที)", "ความก้าวหน้า (%)", ...topicHeaders, "คะแนนรวมทั้งหมด"
  ];

  const rows = list.map((s, idx) => {
    const progress = s.progress || {};
    const done = allTopicsList.filter(t => progress[t.id]?.completed).length;
    const pct = allTopicsList.length > 0 ? Math.round((done / allTopicsList.length) * 100) : 0;
    const firstStr = formatThaiDateTime(s.firstLogin || s.createdAt);
    const lastStr = formatThaiDateTime(s.lastActiveAt || s.lastLogin);
    const durStr = formatDuration(s.totalTimeSeconds);
    const durMins = ((Number(s.totalTimeSeconds) || 0) / 60).toFixed(1);

    const topicScores = allTopicsList.map(t => {
      const item = progress[t.id];
      return item && item.completed ? (Number(item.score) || 0) : 0;
    });

    return [
      idx + 1,
      escapeCsvCell(s.username),
      escapeCsvCell(s.firstName),
      escapeCsvCell(s.lastName),
      escapeCsvCell(s.displayName),
      escapeCsvCell(s.classGroup),
      escapeCsvCell(firstStr),
      escapeCsvCell(lastStr),
      Number(s.loginCount) || 0,
      escapeCsvCell(durStr),
      durMins,
      `${pct}%`,
      ...topicScores,
      Number(s.totalScore) || 0
    ].join(",");
  });

  const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = `รายงานการเรียน_30104-0003_${filterName}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

window.viewStudentWork = function(username) {
  const student = allStudents.find(s => s.username === username);
  if (!student) return;

  setTextSafe('grade-student-name', `ผลงานของ: ${student.firstName} ${student.lastName} (${student.displayName})`);
  const summaryEl = document.getElementById('grade-student-summary');
  if (summaryEl) {
    summaryEl.innerHTML = `
      <strong>เข้าครั้งแรก:</strong> ${escapeHtml(formatThaiDateTime(student.firstLogin || student.createdAt))} &nbsp;|&nbsp;
      <strong>เข้าล่าสุด:</strong> ${escapeHtml(formatThaiDateTime(student.lastActiveAt || student.lastLogin))} &nbsp;|&nbsp;
      <strong>เข้าใช้งาน:</strong> ${Number(student.loginCount) || 0} ครั้ง &nbsp;|&nbsp;
      <strong>เวลาเรียนสะสม:</strong> ${escapeHtml(formatDuration(student.totalTimeSeconds))}
    `;
  }

  const progress = student.progress || {};
  const safeUserJs = escapeJsStr(username);

  const html = allTopicsList.map((topic, idx) => {
    const item = progress[topic.id];
    if (item && item.completed) {
      const currentScore = Number(item.score) || 0;
      const subTime = item.submittedAt ? ` • ส่งเมื่อ ${formatThaiDateTime(item.submittedAt)}` : "";
      return `
        <div style="border:1px solid #e2e8f0; border-radius:12px; padding:14px; margin-bottom:12px; background:#f8fafc;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div>
              <strong>${escapeHtml(topic.title)}</strong>
              <div style="font-size:0.82rem; color:#64748b;">${escapeHtml(subTime)}</div>
            </div>
            <span class="badge badge-done">คะแนน: ${currentScore}/10</span>
          </div>
          ${item.type === 'written' ? `<p style="background:#ffffff; border:1px solid #cbd5e1; padding:10px; border-radius:8px; margin:10px 0; white-space:pre-wrap;"><strong>คำตอบนักเรียน:</strong><br>${escapeHtml(item.answer)}</p>` : ''}
          <div style="margin-top:10px; display:flex; align-items:center; gap:8px;">
            <span style="font-size:0.9rem;">แก้ไขคะแนน:</span>
            <input type="number" id="score_input_${idx}" value="${currentScore}" min="0" max="10" style="width:80px; padding:6px 10px;">
            <button class="btn btn-primary btn-sm" onclick="updateScore('${safeUserJs}', ${idx})">บันทึกคะแนน</button>
          </div>
        </div>
      `;
    } else if (item && item.studied) {
      return `<div style="border:1px solid #bfdbfe; border-radius:10px; padding:12px; margin-bottom:8px; background:#eff6ff; color:#1e40af;"><strong>${escapeHtml(topic.title)}:</strong> 📖 อ่านเนื้อหาแล้ว (ยังไม่ส่งแบบทดสอบ)</div>`;
    } else {
      return `<div style="border:1px solid #f1f5f9; border-radius:10px; padding:12px; margin-bottom:8px; color:#94a3b8;"><strong>${escapeHtml(topic.title)}:</strong> ยังไม่เข้าเรียน</div>`;
    }
  }).join('');

  const detailsEl = document.getElementById('grade-details');
  if (detailsEl) {
    detailsEl.innerHTML = html || "<p>ยังไม่มีข้อมูลหัวข้อบทเรียนใน Google Sheet</p>";
  }
  document.getElementById('grade-modal')?.classList.remove('hidden');
};

window.updateScore = async function(username, topicIdx) {
  const student = allStudents.find(s => s.username === username);
  const topic = allTopicsList[topicIdx];
  if (!student || !topic) return;

  const inputEl = document.getElementById(`score_input_${topicIdx}`);
  const parsed = Number(inputEl?.value);
  if (Number.isNaN(parsed) || parsed < 0 || parsed > 10) {
    return alert("กรุณากรอกคะแนนเป็นตัวเลขระหว่าง 0 ถึง 10");
  }
  const newScore = Math.round(parsed);

  const existingProgress = student.progress || {};
  if (!existingProgress[topic.id]) return;

  const updatedProgress = {
    ...existingProgress,
    [topic.id]: {
      ...existingProgress[topic.id],
      score: newScore,
      teacherGraded: true
    }
  };
  const totalScore = Object.values(updatedProgress).reduce((sum, item) => sum + (Number(item?.score) || 0), 0);

  try {
    await updateDoc(doc(db, "users", username), {
      progress: updatedProgress,
      totalScore
    });
    student.progress = updatedProgress;
    student.totalScore = totalScore;
    viewStudentWork(username);
    alert("อัปเดตคะแนนเรียบร้อย");
  } catch (err) {
    console.error("อัปเดตคะแนนไม่สำเร็จ:", err);
    alert("เกิดข้อผิดพลาดในการบันทึกคะแนน กรุณาลองใหม่");
  }
};

window.adminResetPass = async function(username) {
  const student = allStudents.find(s => s.username === username);
  if (!student) return;

  const newPass = prompt(`ตั้งรหัสผ่านใหม่ให้ ${student.firstName} (Username: ${username}):`, "1234");
  if (newPass === null) return;

  const trimmedPass = newPass.trim();
  if (!trimmedPass) {
    return alert("กรุณากรอกรหัสผ่านใหม่");
  }

  try {
    const newHash = await hashPassword(trimmedPass);
    await updateDoc(doc(db, "users", username), { passwordHash: newHash });
    alert(`รีเซ็ตรหัสผ่านของ ${student.firstName} เป็น "${trimmedPass}" เรียบร้อยแล้ว`);
  } catch (err) {
    console.error("รีเซ็ตรหัสผ่านไม่สำเร็จ:", err);
    alert("เกิดข้อผิดพลาดในการรีเซ็ตรหัสผ่าน: " + err.message);
  }
};

// อัปเดตสถานะออนไลน์ในตารางทุก 30 วินาที
setInterval(() => {
  if (allStudents.length > 0) renderTeacherTable();
}, 30000);

initTeacherPage();
