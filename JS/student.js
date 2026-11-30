import { db, SHEET_API_URL } from './firebase-config.js';
import { doc, onSnapshot, updateDoc, collection, query, where } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const currentUsername = localStorage.getItem("currentUser");
if (!currentUsername) window.location.href = "index.html";

let chaptersData = [];
let currentUserData = null;
let allStudents = [];
let activeTopic = null;
let currentRenderedQuestions = [];

function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatMediaHtml(imageUrl, videoUrl) {
  let html = "";
  if (imageUrl) {
    html += `<div style="margin:15px 0; text-align:center;"><img src="${imageUrl}" alt="ภาพประกอบบทเรียน" style="max-width:100%; border-radius:8px; box-shadow:0 2px 6px rgba(0,0,0,0.1);"></div>`;
  }
  if (videoUrl) {
    let embedUrl = videoUrl;
    if (videoUrl.includes("youtube.com/watch?v=")) {
      const vidId = videoUrl.split("v=")[1].split("&")[0];
      embedUrl = `https://www.youtube.com/embed/${vidId}`;
    } else if (videoUrl.includes("youtu.be/")) {
      const vidId = videoUrl.split("youtu.be/")[1].split("?")[0];
      embedUrl = `https://www.youtube.com/embed/${vidId}`;
    }
    if (embedUrl.includes("youtube.com/embed/")) {
      html += `<div style="position:relative; padding-bottom:56.25%; height:0; margin:15px 0; border-radius:8px; overflow:hidden;">
        <iframe src="${embedUrl}" style="position:absolute; top:0; left:0; width:100%; height:100%; border:0;" allowfullscreen></iframe>
      </div>`;
    } else {
      html += `<div style="margin:12px 0;"><a href="${videoUrl}" target="_blank" class="btn btn-outline btn-sm">🔗 เปิดสื่อการสอน / เอกสารประกอบเพิ่มเติม</a></div>`;
    }
  }
  return html;
}

function getAllTopics() {
  return chaptersData.flatMap(ch => ch.topics);
}

async function loadSheetData() {
  try {
    const res = await fetch(SHEET_API_URL);
    const data = await res.json();
    if (data && data.length > 0) {
      chaptersData = data;
      if (currentUserData) {
        updateProgressUI();
        renderLessons();
        renderLeaderboard();
      }
    } else {
      document.getElementById('lessons-list').innerHTML = `<div class="card"><p>ยังไม่มีข้อมูลบทเรียนใน Google Sheet (กรุณารันฟังก์ชัน setupSheets ใน Apps Script ก่อน)</p></div>`;
    }
  } catch (err) {
    console.error("โหลดข้อมูลจาก Google Sheet ไม่สำเร็จ:", err);
    document.getElementById('lessons-list').innerHTML = `<div class="card"><p style="color:#dc2626;">⚠️ โหลดบทเรียนไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ Deploy ของ Apps Script (ต้องตั้งเป็น Anyone)</p></div>`;
  }
}

onSnapshot(doc(db, "users", currentUsername), (docSnap) => {
  if (!docSnap.exists()) {
    localStorage.removeItem("currentUser");
    window.location.href = "index.html";
    return;
  }
  currentUserData = docSnap.data();
  document.getElementById('nav-display-name').textContent = `${currentUserData.displayName} (${currentUserData.classGroup})`;
  if (chaptersData.length > 0) {
    updateProgressUI();
    renderLessons();
    renderLeaderboard();
  }
});

onSnapshot(query(collection(db, "users"), where("role", "==", "student")), (snap) => {
  allStudents = [];
  snap.forEach(d => allStudents.push(d.data()));
  if (chaptersData.length > 0) renderLeaderboard();
});

function updateProgressUI() {
  const allTopics = getAllTopics();
  const progress = currentUserData.progress || {};
  const completedCount = allTopics.filter(t => progress[t.id]?.completed).length;
  const percent = allTopics.length > 0 ? Math.round((completedCount / allTopics.length) * 100) : 0;

  document.getElementById('progress-text').textContent = `เรียนและส่งงานแล้ว ${completedCount} / ${allTopics.length} หน่วย (คะแนนรวม: ${currentUserData.totalScore || 0} คะแนน)`;
  const bar = document.getElementById('progress-bar');
  bar.style.width = `${percent}%`;
  bar.textContent = `${percent}%`;
}

function renderLessons() {
  const container = document.getElementById('lessons-list');
  const progress = currentUserData.progress || {};

  container.innerHTML = chaptersData.map(ch => {
    const topicsHtml = ch.topics.map(topic => {
      const status = progress[topic.id];
      const badge = status?.completed
        ? `<span class="badge badge-done">ส่งแล้ว (${status.score}/10)</span>`
        : `<span class="badge badge-pending">ยังไม่ส่งงาน</span>`;

      return `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:12px 0; border-top:1px solid #e2e8f0; flex-wrap:wrap; gap:10px;">
          <div>
            <div style="font-weight:600;">${topic.title}</div>
            <div style="margin-top:4px;">${badge}</div>
          </div>
          <button class="btn btn-primary btn-sm" onclick="openTopic('${ch.id}', '${topic.id}')">📖 เข้าเรียน / ทำแบบทดสอบ</button>
        </div>
      `;
    }).join('');

    return `
      <div class="card">
        <h3 style="margin-bottom:10px;">${ch.title}</h3>
        <div>${topicsHtml}</div>
      </div>
    `;
  }).join('');
}

window.openTopic = function(chId, topicId) {
  const chapter = chaptersData.find(c => c.id === chId);
  if (!chapter) return;
  activeTopic = chapter.topics.find(t => t.id === topicId);
  if (!activeTopic) return;

  const submitBtn = document.getElementById('submit-quiz-btn');
  if (submitBtn) submitBtn.classList.remove('hidden');

  document.getElementById('modal-title').textContent = activeTopic.title;
  const mediaHtml = formatMediaHtml(activeTopic.imageUrl, activeTopic.videoUrl);
  document.getElementById('modal-content-area').innerHTML = `
    <div style="font-size:1.02rem; line-height:1.7;">${activeTopic.content}</div>
    ${mediaHtml}
  `;

  const qContainer = document.getElementById('quiz-questions');
  if (activeTopic.type === "mcq" && activeTopic.questions.length > 0) {
    // สุ่มข้อสอบและจำกัดสูงสุด 10 ข้อต่อหน่วย พร้อมสุ่มตำแหน่งตัวเลือกแต่ละข้อ
    currentRenderedQuestions = shuffleArray(activeTopic.questions).slice(0, 10).map(item => ({
      ...item,
      shuffledOptions: shuffleArray(item.options)
    }));

    qContainer.innerHTML = `<h4 style="margin-top:15px; border-top:2px solid #e2e8f0; padding-top:15px;">📝 แบบทดสอบท้ายหน่วย (${currentRenderedQuestions.length} ข้อ)</h4>` + 
      currentRenderedQuestions.map((item, idx) => `
        <div class="form-group" id="q_box_${idx}" style="margin-top:12px; padding:14px; border:1px solid #e2e8f0; border-radius:8px;">
          <label>${idx + 1}. ${item.q}</label>
          ${item.shuffledOptions.map((opt, optIdx) => `
            <div style="margin:6px 0;">
              <label style="font-weight:normal; cursor:pointer; display:flex; align-items:flex-start; gap:8px;">
                <input type="radio" name="q_${idx}" value="${optIdx}" required style="width:auto; margin-top:4px;">
                <span>${opt.text}</span>
              </label>
            </div>
          `).join('')}
          <div id="feedback_${idx}" class="hidden" style="margin-top:10px; padding:10px; border-radius:6px; font-size:0.92rem;"></div>
        </div>
      `).join('');
  } else if (activeTopic.type === "written") {
    currentRenderedQuestions = [];
    const prevAns = currentUserData.progress?.[topicId]?.answer || "";
    qContainer.innerHTML = `
      <h4 style="margin-top:15px; border-top:2px solid #e2e8f0; padding-top:15px;">✍️ กิจกรรม / ใบงานท้ายหน่วย</h4>
      <div class="form-group">
        <label>${activeTopic.prompt}</label>
        <textarea id="written-ans" rows="4" required placeholder="พิมพ์คำตอบของคุณที่นี่...">${prevAns}</textarea>
      </div>
      <div id="written-feedback" class="hidden" style="margin-top:10px; padding:10px; border-radius:6px; background:#eff6ff; color:#1e40af;"></div>
    `;
  } else {
    currentRenderedQuestions = [];
    qContainer.innerHTML = `<p style="color:#64748b; margin-top:10px;">หน่วยนี้ไม่มีแบบทดสอบ กดปุ่มด้านล่างเพื่อบันทึกว่าเรียนจบหน่วยนี้แล้ว</p>`;
  }

  document.getElementById('lesson-modal').classList.remove('hidden');
};

document.getElementById('quiz-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeTopic) return;

  let score = 10;
  let answerText = "";

  if (activeTopic.type === "mcq" && currentRenderedQuestions.length > 0) {
    let correct = 0;
    currentRenderedQuestions.forEach((item, idx) => {
      const selectedInput = document.querySelector(`input[name="q_${idx}"]:checked`);
      const chosenOpt = item.shuffledOptions[parseInt(selectedInput.value)];
      const box = document.getElementById(`q_box_${idx}`);
      const fb = document.getElementById(`feedback_${idx}`);
      fb.classList.remove('hidden');

      document.querySelectorAll(`input[name="q_${idx}"]`).forEach(inp => inp.disabled = true);

      if (chosenOpt.isCorrect) {
        correct++;
        box.style.borderColor = "#16a34a";
        box.style.background = "#f0fdf4";
        fb.style.background = "#dcfce7";
        fb.style.color = "#166534";
        fb.innerHTML = `✅ <strong>ถูกต้อง!</strong>`;
      } else {
        box.style.borderColor = "#dc2626";
        box.style.background = "#fef2f2";
        fb.style.background = "#fee2e2";
        fb.style.color = "#991b1b";
        fb.innerHTML = `
          ❌ <strong>ตอบผิด</strong> (คุณเลือก: ${chosenOpt.text})<br>
          ✔️ <strong>คำตอบที่ถูกต้องคือ:</strong> ${item.correctText}<br>
          💡 <strong>คำอธิบาย:</strong> ${item.explanation}
        `;
      }
    });
    score = Math.round((correct / currentRenderedQuestions.length) * 10);
  } else if (activeTopic.type === "written") {
    answerText = document.getElementById('written-ans').value.trim();
    score = 10;
    if (activeTopic.writtenGuide) {
      const wFb = document.getElementById('written-feedback');
      wFb.classList.remove('hidden');
      wFb.innerHTML = `💡 <strong>แนวคำตอบสำหรับทบทวน:</strong> ${activeTopic.writtenGuide}`;
    }
  }

  const newProgress = { ...(currentUserData.progress || {}) };
  newProgress[activeTopic.id] = {
    completed: true,
    score,
    type: activeTopic.type,
    answer: answerText,
    submittedAt: new Date().toISOString()
  };

  const totalScore = Object.values(newProgress).reduce((sum, item) => sum + (item.score || 0), 0);

  await updateDoc(doc(db, "users", currentUsername), {
    progress: newProgress,
    totalScore
  });

  document.getElementById('submit-quiz-btn').classList.add('hidden');
  alert(`บันทึกผลคะแนนเรียบร้อย! คุณได้ ${score} / 10 คะแนน (สามารถเลื่อนดูเฉลยและคำอธิบายด้านล่างได้เลย)`);
});

window.renderLeaderboard = function() {
  if (!currentUserData) return;
  const totalTopicsCount = getAllTopics().length;
  const filter = document.getElementById('rank-filter').value;
  let filtered = [...allStudents];
  if (filter === "my-group") {
    filtered = filtered.filter(s => s.classGroup === currentUserData.classGroup);
  }
  filtered.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));

  document.getElementById('rank-body').innerHTML = filtered.map((s, idx) => {
    const done = Object.values(s.progress || {}).filter(p => p.completed).length;
    const pct = totalTopicsCount > 0 ? Math.round((done / totalTopicsCount) * 100) : 0;
    const isMe = s.username === currentUsername ? 'style="background:#eff6ff; font-weight:bold;"' : '';
    return `
      <tr ${isMe}>
        <td>#${idx + 1}</td>
        <td>${s.displayName}</td>
        <td>${pct}% (${done}/${totalTopicsCount})</td>
        <td><strong>${s.totalScore || 0}</strong></td>
      </tr>
    `;
  }).join('');
};

loadSheetData();