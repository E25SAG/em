import { db, SHEET_API_URL } from './firebase-config.js';
import { hashPassword } from './auth.js';
import { doc, getDoc, updateDoc, collection, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const currentUsername = localStorage.getItem("currentUser");
if (!currentUsername) window.location.href = "index.html";

getDoc(doc(db, "users", currentUsername)).then(snap => {
  if (!snap.exists() || snap.data().role !== "teacher") {
    alert("ไม่มีสิทธิ์เข้าถึงหน้านี้");
    window.location.href = "index.html";
  }
});

let allStudents = [];
let allTopicsList = [];

async function loadTopicsForTeacher() {
  try {
    const res = await fetch(SHEET_API_URL);
    const chapters = await res.json();
    allTopicsList = chapters.flatMap(ch => ch.topics);
    renderTeacherTable();
  } catch (err) {
    console.error("Sheet load error:", err);
  }
}

onSnapshot(query(collection(db, "users"), where("role", "==", "student")), (snap) => {
  allStudents = [];
  snap.forEach(d => allStudents.push(d.data()));
  renderTeacherTable();
});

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
  const totalTopics = allTopicsList.length || 1;

  if (list.length === 0) {
    document.getElementById('teacher-table-body').innerHTML = `<tr><td colspan="8" style="text-align:center; color:#64748b;">ยังไม่มีข้อมูลนักเรียนในกลุ่มที่เลือก</td></tr>`;
    return;
  }

  document.getElementById('teacher-table-body').innerHTML = list.map((s, idx) => {
    const progress = s.progress || {};
    const done = Object.values(progress).filter(p => p.completed).length;
    const pct = allTopicsList.length > 0 ? Math.round((done / totalTopics) * 100) : 0;
    const lastDate = s.lastLogin ? new Date(s.lastLogin).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-';

    return `
      <tr>
        <td><strong>#${idx + 1}</strong></td>
        <td>${s.displayName}</td>
        <td>${s.firstName} ${s.lastName}<br><small style="color:#64748b;">(User: ${s.username})</small></td>
        <td>${s.classGroup}</td>
        <td>${s.loginCount || 0} ครั้ง<br><small style="color:#64748b;">ล่าสุด: ${lastDate}</small></td>
        <td>${pct}% (${done}/${allTopicsList.length})</td>
        <td><strong>${s.totalScore || 0}</strong></td>
        <td>
          <button class="btn btn-primary btn-sm" onclick="viewStudentWork('${s.username}')">ดูงาน/ให้คะแนน</button>
          <button class="btn btn-outline btn-sm" style="margin-top:4px;" onclick="adminResetPass('${s.username}', '${s.firstName}')">รีเซ็ตรหัส</button>
        </td>
      </tr>
    `;
  }).join('');
};

window.exportScoresCSV = function() {
  const list = getFilteredStudents();
  if (list.length === 0) return alert("ไม่มีข้อมูลนักเรียนในกลุ่มที่เลือก");

  const filterName = document.getElementById('class-filter').value;
  const topicHeaders = allTopicsList.map(t => `"${t.title.replace(/"/g, '""')}"`);
  
  const headers = [
    "อันดับ", "Username", "ชื่อจริง", "นามสกุล", "Display Name", "กลุ่มเรียน", 
    "จำนวนครั้งที่เข้าใช้", "เข้าใช้ล่าสุด", "ความก้าวหน้า (%)", ...topicHeaders, "คะแนนรวมทั้งหมด"
  ];

  const rows = list.map((s, idx) => {
    const progress = s.progress || {};
    const done = Object.values(progress).filter(p => p.completed).length;
    const pct = allTopicsList.length > 0 ? Math.round((done / allTopicsList.length) * 100) : 0;
    const lastDate = s.lastLogin ? new Date(s.lastLogin).toLocaleString('th-TH') : '-';

    const topicScores = allTopicsList.map(t => {
      const item = progress[t.id];
      return item && item.completed ? item.score : 0;
    });

    return [
      idx + 1,
      `"${s.username}"`,
      `"${s.firstName}"`,
      `"${s.lastName}"`,
      `"${s.displayName}"`,
      `"${s.classGroup}"`,
      s.loginCount || 0,
      `"${lastDate}"`,
      `${pct}%`,
      ...topicScores,
      s.totalScore || 0
    ].join(",");
  });

  const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement("a");
  link.href = url;
  link.download = `คะแนนวิชา_30104-0003_${filterName}_${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

window.viewStudentWork = function(username) {
  const student = allStudents.find(s => s.username === username);
  if (!student) return;

  document.getElementById('grade-student-name').textContent = `ผลงานของ: ${student.firstName} ${student.lastName} (${student.displayName})`;
  const progress = student.progress || {};

  let html = allTopicsList.map(topic => {
    const item = progress[topic.id];
    if (item && item.completed) {
      return `
        <div style="border-bottom:1px solid #cbd5e1; padding:12px 0;">
          <strong>${topic.title}:</strong> คะแนนปัจจุบัน ${item.score}/10 
          ${item.type === 'written' ? `<p style="background:#f1f5f9; padding:10px; border-radius:6px; margin:6px 0;"><strong>คำตอบ:</strong> ${item.answer}</p>` : ''}
          <div style="margin-top:6px;">
            แก้ไขคะแนน: <input type="number" id="score_${topic.id}" value="${item.score}" min="0" max="10" style="width:75px; padding:4px; display:inline-block;">
            <button class="btn btn-primary btn-sm" onclick="updateScore('${username}', '${topic.id}')">บันทึกคะแนน</button>
          </div>
        </div>
      `;
    } else {
      return `<div style="border-bottom:1px solid #cbd5e1; padding:12px 0; color:#64748b;"><strong>${topic.title}:</strong> ยังไม่ส่งงาน</div>`;
    }
  }).join('');

  document.getElementById('grade-details').innerHTML = html || "<p>ยังไม่มีข้อมูลหัวข้อบทเรียน</p>";
  document.getElementById('grade-modal').classList.remove('hidden');
};

window.updateScore = async function(username, topicId) {
  const student = allStudents.find(s => s.username === username);
  const newScore = parseInt(document.getElementById(`score_${topicId}`).value) || 0;

  const updatedProgress = { ...student.progress };
  updatedProgress[topicId].score = newScore;
  const totalScore = Object.values(updatedProgress).reduce((sum, item) => sum + (item.score || 0), 0);

  await updateDoc(doc(db, "users", username), {
    progress: updatedProgress,
    totalScore
  });
  alert("อัปเดตคะแนนเรียบร้อย");
};

window.adminResetPass = async function(username, firstName) {
  const newPass = prompt(`ตั้งรหัสผ่านใหม่ให้ ${firstName} (Username: ${username}):`, "1234");
  if (!newPass) return;

  const newHash = await hashPassword(newPass);
  await updateDoc(doc(db, "users", username), { passwordHash: newHash });
  alert(`รีเซ็ตรหัสผ่านของ ${firstName} เป็น "${newPass}" เรียบร้อยแล้ว`);
};

loadTopicsForTeacher();