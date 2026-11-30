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
  // ป้องกัน Excel CSV Formula Injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return `"${str.replace(/"/g, '""')}"`;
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
    alert("⚠️ โหลดรายการบทเรียนจาก Google Sheet ไม่สำเร็จ ข้อมูลความก้าวหน้าอาจไม่แสดงครบถ้วน");
  }
}

function getFilteredStudents() {
  const filter = document.getElementById('class-filter').value;
  let list = [...allStudents];
  if (filter !== "all") {
    list = list.filter(s => s.classGroup === filter);
  }
  list.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  return list;
}

window.renderTeacherTable = function() {
  const list = getFilteredStudents();
  const totalTopics = allTopicsList.length;

  if (list.length === 0) {
    document.getElementById('teacher-table-body').innerHTML = `<tr><td colspan="8" style="text-align:center; color:#64748b;">ยังไม่มีข้อมูลนักเรียนในกลุ่มที่เลือก</td></tr>`;
    return;
  }

  document.getElementById('teacher-table-body').innerHTML = list.map((s, idx) => {
    const progress = s.progress || {};
    const done = totalTopics > 0
      ? allTopicsList.filter(t => progress[t.id]?.completed).length
      : Object.values(progress).filter(p => p?.completed).length;
    const pct = totalTopics > 0 ? Math.round((done / totalTopics) * 100) : 0;
    const lastDate = s.lastLogin ? new Date(s.lastLogin).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-';
    const safeUserJs = escapeJsStr(s.username);

    return `
      <tr>
        <td><strong>#${idx + 1}</strong></td>
        <td>${escapeHtml(s.displayName)}</td>
        <td>${escapeHtml(s.firstName)} ${escapeHtml(s.lastName)}<br><small style="color:#64748b;">(User: ${escapeHtml(s.username)})</small></td>
        <td>${escapeHtml(s.classGroup)}</td>
        <td>${Number(s.loginCount) || 0} ครั้ง<br><small style="color:#64748b;">ล่าสุด: ${escapeHtml(lastDate)}</small></td>
        <td>${pct}% (${done}/${totalTopics})</td>
        <td><strong>${Number(s.totalScore) || 0}</strong></td>
        <td>
          <button class="btn btn-primary btn-sm" onclick="viewStudentWork('${safeUserJs}')">ดูงาน/ให้คะแนน</button>
          <button class="btn btn-outline btn-sm" style="margin-top:4px;" onclick="adminResetPass('${safeUserJs}')">รีเซ็ตรหัส</button>
        </td>
      </tr>
    `;
  }).join('');
};

window.exportScoresCSV = function() {
  const list = getFilteredStudents();
  if (list.length === 0) return alert("ไม่มีข้อมูลนักเรียนในกลุ่มที่เลือก");

  const filterName = document.getElementById('class-filter').value;
  const topicHeaders = allTopicsList.map(t => escapeCsvCell(t.title));

  const headers = [
    "อันดับ", "Username", "ชื่อจริง", "นามสกุล", "Display Name", "กลุ่มเรียน",
    "จำนวนครั้งที่เข้าใช้", "เข้าใช้ล่าสุด", "ความก้าวหน้า (%)", ...topicHeaders, "คะแนนรวมทั้งหมด"
  ];

  const rows = list.map((s, idx) => {
    const progress = s.progress || {};
    const done = allTopicsList.filter(t => progress[t.id]?.completed).length;
    const pct = allTopicsList.length > 0 ? Math.round((done / allTopicsList.length) * 100) : 0;
    const lastDate = s.lastLogin ? new Date(s.lastLogin).toLocaleString('th-TH') : '-';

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
      Number(s.loginCount) || 0,
      escapeCsvCell(lastDate),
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
  link.download = `คะแนนวิชา_30104-0003_${filterName}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

window.viewStudentWork = function(username) {
  const student = allStudents.find(s => s.username === username);
  if (!student) return;

  document.getElementById('grade-student-name').textContent = `ผลงานของ: ${student.firstName} ${student.lastName} (${student.displayName})`;
  const progress = student.progress || {};
  const safeUserJs = escapeJsStr(username);

  const html = allTopicsList.map((topic, idx) => {
    const item = progress[topic.id];
    if (item && item.completed) {
      const currentScore = Number(item.score) || 0;
      return `
        <div style="border-bottom:1px solid #cbd5e1; padding:12px 0;">
          <strong>${escapeHtml(topic.title)}:</strong> คะแนนปัจจุบัน ${currentScore}/10
          ${item.type === 'written' ? `<p style="background:#f1f5f9; padding:10px; border-radius:6px; margin:6px 0; white-space:pre-wrap;"><strong>คำตอบ:</strong> ${escapeHtml(item.answer)}</p>` : ''}
          <div style="margin-top:6px;">
            แก้ไขคะแนน: <input type="number" id="score_input_${idx}" value="${currentScore}" min="0" max="10" style="width:75px; padding:4px; display:inline-block;">
            <button class="btn btn-primary btn-sm" onclick="updateScore('${safeUserJs}', ${idx})">บันทึกคะแนน</button>
          </div>
        </div>
      `;
    } else {
      return `<div style="border-bottom:1px solid #cbd5e1; padding:12px 0; color:#64748b;"><strong>${escapeHtml(topic.title)}:</strong> ยังไม่ส่งงาน</div>`;
    }
  }).join('');

  document.getElementById('grade-details').innerHTML = html || "<p>ยังไม่มีข้อมูลหัวข้อบทเรียน</p>";
  document.getElementById('grade-modal').classList.remove('hidden');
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

  const newPass = prompt(`ตั้งรหัสผ่านใหม่ให้ ${student.firstName} (Username: ${username}) [อย่างน้อย 4 ตัวอักษร]:`, "1234");
  if (newPass === null) return;

  const trimmedPass = newPass.trim();
  if (trimmedPass.length < 4) {
    return alert("รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร");
  }

  try {
    const newHash = await hashPassword(trimmedPass);
    await updateDoc(doc(db, "users", username), { passwordHash: newHash });
    alert(`รีเซ็ตรหัสผ่านของ ${student.firstName} เป็น "${trimmedPass}" เรียบร้อยแล้ว`);
  } catch (err) {
    console.error("รีเซ็ตรหัสผ่านไม่สำเร็จ:", err);
    alert(err.message || "เกิดข้อผิดพลาดในการรีเซ็ตรหัสผ่าน");
  }
};

initTeacherPage();