import { db, SHEET_API_URL } from './firebase-config.js';
import { doc, onSnapshot, updateDoc, collection, query, where, increment } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const currentUsername = localStorage.getItem("currentUser");
if (!currentUsername) window.location.href = "index.html";

// ⏱️ ตั้งเวลาขั้นต่ำที่บังคับให้นักเรียนอ่านเนื้อหาก่อนทำแบบทดสอบ (วินาที)
const MIN_STUDY_SECONDS = 20;

let chaptersData = [];
let currentUserData = null;
let allStudents = [];
let activeTopic = null;
let currentRenderedQuestions = [];
let studyTimerInterval = null;
const studiedInSession = new Set();

// ระบบนับระยะเวลาอยู่ในระบบ (บันทึกทุก 30 วินาที และเมื่อปิด/สลับแท็บ)
let unsavedSeconds = 0;
let isFlushingTime = false;

setInterval(() => {
  if (document.visibilityState === "visible" && currentUserData) {
    unsavedSeconds += 1;
    if (unsavedSeconds >= 30) {
      flushStudyTime();
    }
  }
}, 1000);

async function flushStudyTime(minSec = 5) {
  if (isFlushingTime || unsavedSeconds < minSec || !currentUsername || !currentUserData) return;
  const secondsToSave = unsavedSeconds;
  unsavedSeconds = 0;
  isFlushingTime = true;
  try {
    await updateDoc(doc(db, "users", currentUsername), {
      totalTimeSeconds: increment(secondsToSave),
      lastActiveAt: new Date().toISOString()
    });
  } catch (err) {
    unsavedSeconds += secondsToSave;
    console.error("บันทึกเวลาอยู่ในระบบไม่สำเร็จ:", err);
  } finally {
    isFlushingTime = false;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    flushStudyTime(5);
  }
});

window.addEventListener("pagehide", () => {
  flushStudyTime(5);
});

window.logoutStudent = async function() {
  await flushStudyTime(1);
  localStorage.removeItem("currentUser");
  window.location.href = "index.html";
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatContentHtml(rawContent) {
  const text = String(rawContent ?? "");
  if (!text.trim()) return "<p style='color:#64748b;'>ไม่มีเนื้อหาข้อความในหน่วยนี้</p>";
  if (!/<[a-z][\s\S]*>/i.test(text)) {
    return escapeHtml(text).replace(/\r?\n/g, "<br>");
  }
  return text.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "");
}

function sanitizeUrl(url) {
  try {
    const parsed = new URL(String(url).trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
  } catch {
    return "";
  }
  return "";
}

function getYouTubeEmbedUrl(url) {
  const safeUrl = sanitizeUrl(url);
  if (!safeUrl) return "";
  const match = safeUrl.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? `https://www.youtube.com/embed/${match[1]}` : "";
}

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
  const safeImg = sanitizeUrl(imageUrl);
  if (safeImg) {
    html += `<div style="margin:16px 0; text-align:center;"><img src="${escapeHtml(safeImg)}" alt="ภาพประกอบบทเรียน" style="max-width:100%; border-radius:10px; box-shadow:0 4px 12px rgba(0,0,0,0.08);"></div>`;
  }
  const safeVideo = sanitizeUrl(videoUrl);
  if (safeVideo) {
    const embedUrl = getYouTubeEmbedUrl(safeVideo);
    if (embedUrl) {
      html += `<div style="position:relative; padding-bottom:56.25%; height:0; margin:16px 0; border-radius:12px; overflow:hidden; box-shadow:0 4px 12px rgba(0,0,0,0.1);">
        <iframe src="${escapeHtml(embedUrl)}" style="position:absolute; top:0; left:0; width:100%; height:100%; border:0;" allowfullscreen></iframe>
      </div>`;
    } else {
      html += `<div style="margin:14px 0;"><a href="${escapeHtml(safeVideo)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">🔗 เปิดสื่อการสอน / เอกสารประกอบเพิ่มเติม</a></div>`;
    }
  }
  return html;
}

function getAllTopics() {
  return chaptersData.flatMap(ch => (Array.isArray(ch.topics) ? ch.topics : []));
}

window.closeLessonModal = function() {
  if (studyTimerInterval) {
    clearInterval(studyTimerInterval);
    studyTimerInterval = null;
  }
  const modal = document.getElementById('lesson-modal');
  const contentArea = document.getElementById('modal-content-area');
  if (modal) modal.classList.add('hidden');
  if (contentArea) contentArea.innerHTML = '';
};

async function loadSheetData() {
  let data;
  try {
    const res = await fetch(SHEET_API_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    console.error("โหลดข้อมูลจาก Google Sheet ไม่สำเร็จ:", err);
    const listEl = document.getElementById('lessons-list');
    if (listEl) {
      listEl.innerHTML = `<div class="card"><p style="color:#dc2626;">⚠️ โหลดบทเรียนไม่สำเร็จ กรุณาตรวจสอบสิทธิ์ Deploy ของ Apps Script (ต้องตั้งเป็น Anyone)</p></div>`;
    }
    return;
  }

  if (Array.isArray(data) && data.length > 0) {
    chaptersData = data;
    if (currentUserData) {
      updateProgressUI();
      renderLessons();
      renderLeaderboard();
    }
  } else {
    const listEl = document.getElementById('lessons-list');
    if (listEl) {
      listEl.innerHTML = `<div class="card"><p>ยังไม่มีข้อมูลบทเรียนใน Google Sheet (กรุณานำเข้าข้อมูลลงใน Google Sheet ก่อน)</p></div>`;
    }
  }
}

if (currentUsername) {
  onSnapshot(doc(db, "users", currentUsername), (docSnap) => {
    if (!docSnap.exists()) {
      localStorage.removeItem("currentUser");
      window.location.href = "index.html";
      return;
    }
    currentUserData = docSnap.data();
    if (currentUserData.role === "teacher") {
      window.location.href = "teacher.html";
      return;
    }
    const navNameEl = document.getElementById('nav-display-name');
    if (navNameEl) {
      navNameEl.textContent = `${currentUserData.displayName} • ${currentUserData.classGroup}`;
    }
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

  loadSheetData();
}

function updateProgressUI() {
  const allTopics = getAllTopics();
  const progress = currentUserData.progress || {};
  const completedCount = allTopics.filter(t => progress[t.id]?.completed).length;
  const percent = allTopics.length > 0 ? Math.round((completedCount / allTopics.length) * 100) : 0;

  const progressTextEl = document.getElementById('progress-text');
  if (progressTextEl) {
    progressTextEl.textContent = allTopics.length > 0
      ? `เรียนและส่งงานแล้ว ${completedCount} จาก ${allTopics.length} หน่วยการเรียนรู้`
      : `ยังไม่มีหน่วยการเรียนรู้ใน Google Sheet (ครูผู้สอนกำลังอัปเดตเนื้อหา)`;
  }

  const statScoreEl = document.getElementById('stat-score');
  if (statScoreEl) {
    statScoreEl.textContent = Number(currentUserData.totalScore) || 0;
  }

  const bar = document.getElementById('progress-bar');
  if (bar) {
    bar.style.width = `${percent}%`;
    bar.textContent = `${percent}%`;
  }
}

function renderLessons() {
  const container = document.getElementById('lessons-list');
  if (!container) return;
  const progress = currentUserData.progress || {};

  container.innerHTML = chaptersData.map((ch, chIdx) => {
    const topics = Array.isArray(ch.topics) ? ch.topics : [];

    const topicsHtml = topics.length > 0
      ? topics.map((topic, topicIdx) => {
          const status = progress[topic.id];
          let badge = `<span class="badge badge-pending">● ยังไม่เข้าเรียน</span>`;
          if (status?.completed) {
            badge = `<span class="badge badge-done">✓ ส่งแล้ว (${Number(status.score) || 0}/10 คะแนน)</span>`;
          } else if (status?.studied || studiedInSession.has(topic.id)) {
            badge = `<span class="badge badge-class">📖 อ่านเนื้อหาแล้ว (รอทำแบบทดสอบ)</span>`;
          }

          return `
            <div class="topic-row">
              <div>
                <div style="font-weight:600; color:#0f172a; margin-bottom:4px;">${escapeHtml(topic.title)}</div>
                <div>${badge}</div>
              </div>
              <button class="btn btn-primary btn-sm" onclick="openTopic(${chIdx}, ${topicIdx})">📖 เข้าเรียน</button>
            </div>
          `;
        }).join('')
      : `<div style="padding:12px; background:#f8fafc; border-radius:10px; color:#64748b; font-size:0.9rem;">
          ⏳ ยังไม่มีข้อมูลหน่วยย่อยในบทนี้ (กรุณาเพิ่มเนื้อหาหน่วยย่อยในส่วนที่ 1 ของ Google Sheet)
        </div>`;

    return `
      <div class="card">
        <div class="chapter-header">
          <span style="font-size:1.3rem;">📘</span>
          <h3 style="font-size:1.12rem; color:#1e3a8a;">${escapeHtml(ch.title)}</h3>
        </div>
        <div>${topicsHtml}</div>
      </div>
    `;
  }).join('');
}

async function markTopicAsStudied(topicId) {
  studiedInSession.add(topicId);
  if (!currentUserData) return;

  const existing = currentUserData.progress?.[topicId] || {};
  if (existing.studied) return;

  const updatedProgress = {
    ...(currentUserData.progress || {}),
    [topicId]: {
      ...existing,
      studied: true,
      studiedAt: new Date().toISOString()
    }
  };

  try {
    await updateDoc(doc(db, "users", currentUsername), {
      progress: updatedProgress
    });
  } catch (err) {
    console.error("บันทึกสถานะการอ่านเนื้อหาไม่สำเร็จ:", err);
  }
}

window.openTopic = function(chIdx, topicIdx) {
  if (studyTimerInterval) {
    clearInterval(studyTimerInterval);
    studyTimerInterval = null;
  }

  const chapter = chaptersData[chIdx];
  if (!chapter || !Array.isArray(chapter.topics)) return;
  activeTopic = chapter.topics[topicIdx];
  if (!activeTopic) return;

  const quizForm = document.getElementById('quiz-form');
  const submitBtn = document.getElementById('submit-quiz-btn');
  if (submitBtn) {
    submitBtn.classList.remove('hidden');
    submitBtn.disabled = false;
    submitBtn.textContent = (activeTopic.type === "mcq" || activeTopic.type === "written")
      ? "ส่งคำตอบและตรวจคะแนน"
      : "บันทึกว่าเรียนจบหน่วยนี้";
  }

  const prevProgress = currentUserData.progress?.[activeTopic.id];
  const isAlreadyStudied = Boolean(
    prevProgress?.completed ||
    prevProgress?.studied ||
    studiedInSession.has(activeTopic.id)
  );

  let unlockBtnLabel = "✅ ศึกษาเนื้อหาจบแล้ว — เริ่มทำแบบทดสอบ";
  if (activeTopic.type === "written") {
    unlockBtnLabel = "✅ ศึกษาเนื้อหาจบแล้ว — ทำใบงานท้ายหน่วย";
  } else if (activeTopic.type !== "mcq") {
    unlockBtnLabel = "✅ ศึกษาเนื้อหาจบแล้ว — บันทึกผลการเรียน";
  }

  const prevScoreNote = prevProgress?.completed
    ? ` (คะแนนครั้งล่าสุดของคุณ: ${Number(prevProgress.score) || 0}/10 คะแนน)`
    : "";

  const gateHtml = isAlreadyStudied
    ? `<div style="margin-top:18px; padding-top:14px; border-top:1px dashed #cbd5e1; color:#059669; font-weight:600; font-size:0.92rem;">
        ✅ คุณศึกษาเนื้อหาหน่วยนี้เรียบร้อยแล้ว สามารถทำแบบทดสอบด้านล่างได้ทันที${prevScoreNote}
      </div>`
    : `<div id="study-gate-box" style="margin-top:20px; padding:18px; background:#eff6ff; border:1.5px solid #bfdbfe; border-radius:12px; text-align:center;">
        <div style="font-weight:700; color:#1e3a8a; margin-bottom:6px;">
          📖 กรุณาศึกษาเนื้อหาและสื่อการสอนด้านบนให้ครบถ้วนก่อนเริ่มทำแบบทดสอบ
        </div>
        <p style="font-size:0.88rem; color:#475569; margin-bottom:14px;">
          ระบบจะปลดล็อกปุ่มทำแบบทดสอบให้อัตโนมัติเมื่อครบเวลาศึกษาเนื้อหา
        </p>
        <button type="button" id="btn-unlock-quiz" class="btn btn-primary" disabled>
          ⏳ กรุณาศึกษาเนื้อหาอีก ${MIN_STUDY_SECONDS} วินาที...
        </button>
      </div>`;

  document.getElementById('modal-title').textContent = activeTopic.title || "";
  const mediaHtml = formatMediaHtml(activeTopic.imageUrl, activeTopic.videoUrl);
  document.getElementById('modal-content-area').innerHTML = `
    <div style="font-size:1.02rem; line-height:1.75; color:#1e293b;">${formatContentHtml(activeTopic.content)}</div>
    ${mediaHtml}
    ${gateHtml}
  `;

  const qContainer = document.getElementById('quiz-questions');
  const questions = Array.isArray(activeTopic.questions) ? activeTopic.questions : [];

  if (activeTopic.type === "mcq" && questions.length > 0) {
    currentRenderedQuestions = shuffleArray(questions).slice(0, 10).map(item => ({
      ...item,
      shuffledOptions: shuffleArray(Array.isArray(item.options) ? item.options : [])
    }));

    qContainer.innerHTML = `<h4 style="margin-bottom:10px; color:#0f172a;">📝 แบบทดสอบท้ายหน่วย (${currentRenderedQuestions.length} ข้อ)</h4>` +
      currentRenderedQuestions.map((item, idx) => `
        <div class="quiz-box" id="q_box_${idx}">
          <div style="font-weight:600; margin-bottom:10px;">${idx + 1}. ${escapeHtml(item.q)}</div>
          ${item.shuffledOptions.map((opt, optIdx) => `
            <label class="option-label">
              <input type="radio" name="q_${idx}" value="${optIdx}" required>
              <span>${escapeHtml(opt.text)}</span>
            </label>
          `).join('')}
          <div id="feedback_${idx}" class="hidden" style="margin-top:12px; padding:12px; border-radius:8px; font-size:0.92rem;"></div>
        </div>
      `).join('');
  } else if (activeTopic.type === "written") {
    currentRenderedQuestions = [];
    const prevAns = currentUserData.progress?.[activeTopic.id]?.answer || "";
    qContainer.innerHTML = `
      <h4 style="margin-bottom:10px; color:#0f172a;">✍️ กิจกรรม / ใบงานท้ายหน่วย</h4>
      <div class="form-group">
        <label>${escapeHtml(activeTopic.prompt || "พิมพ์คำตอบของคุณ")}</label>
        <textarea id="written-ans" rows="4" required placeholder="พิมพ์คำตอบของคุณที่นี่..."></textarea>
      </div>
      <div id="written-feedback" class="hidden" style="margin-top:12px; padding:12px; border-radius:8px; background:#eff6ff; color:#1e40af;"></div>
    `;
    document.getElementById('written-ans').value = prevAns;
  } else {
    currentRenderedQuestions = [];
    qContainer.innerHTML = `<p style="color:#64748b;">หน่วยนี้ไม่มีแบบทดสอบ กดปุ่มด้านล่างเพื่อบันทึกว่าเรียนจบหน่วยนี้แล้ว</p>`;
  }

  if (isAlreadyStudied) {
    quizForm.classList.remove('hidden');
  } else {
    quizForm.classList.add('hidden');
    let remaining = MIN_STUDY_SECONDS;
    const unlockBtn = document.getElementById('btn-unlock-quiz');

    studyTimerInterval = setInterval(() => {
      remaining--;
      if (remaining > 0) {
        if (unlockBtn) {
          unlockBtn.textContent = `⏳ กรุณาศึกษาเนื้อหาอีก ${remaining} วินาที...`;
        }
      } else {
        clearInterval(studyTimerInterval);
        studyTimerInterval = null;
        if (unlockBtn) {
          unlockBtn.disabled = false;
          unlockBtn.className = "btn btn-success";
          unlockBtn.textContent = unlockBtnLabel;
        }
      }
    }, 1000);

    if (unlockBtn) {
      unlockBtn.addEventListener('click', () => {
        markTopicAsStudied(activeTopic.id);
        const gateBox = document.getElementById('study-gate-box');
        if (gateBox) gateBox.classList.add('hidden');
        quizForm.classList.remove('hidden');
        quizForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  document.getElementById('lesson-modal').classList.remove('hidden');
};

document.getElementById('quiz-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeTopic || !currentUserData) return;

  const submitBtn = document.getElementById('submit-quiz-btn');
  const prevItem = currentUserData.progress?.[activeTopic.id];
  let score = 10;
  let answerText = "";
  let teacherGraded = Boolean(prevItem?.teacherGraded);

  if (activeTopic.type === "mcq" && currentRenderedQuestions.length > 0) {
    let correct = 0;
    for (let idx = 0; idx < currentRenderedQuestions.length; idx++) {
      const selectedInput = document.querySelector(`input[name="q_${idx}"]:checked`);
      if (!selectedInput) {
        return alert(`กรุณาเลือกคำตอบข้อที่ ${idx + 1}`);
      }
    }

    currentRenderedQuestions.forEach((item, idx) => {
      const selectedInput = document.querySelector(`input[name="q_${idx}"]:checked`);
      const chosenOpt = item.shuffledOptions[parseInt(selectedInput.value, 10)];
      const box = document.getElementById(`q_box_${idx}`);
      const fb = document.getElementById(`feedback_${idx}`);
      fb.classList.remove('hidden');

      document.querySelectorAll(`input[name="q_${idx}"]`).forEach(inp => { inp.disabled = true; });

      if (chosenOpt && chosenOpt.isCorrect) {
        correct++;
        box.style.borderColor = "#10b981";
        box.style.background = "#f0fdf4";
        fb.style.background = "#dcfce7";
        fb.style.color = "#065f46";
        fb.innerHTML = `✅ <strong>ถูกต้อง!</strong>`;
      } else {
        box.style.borderColor = "#ef4444";
        box.style.background = "#fef2f2";
        fb.style.background = "#fee2e2";
        fb.style.color = "#991b1b";
        const expHtml = item.explanation
          ? `<br>💡 <strong>คำอธิบาย:</strong> ${escapeHtml(item.explanation)}`
          : "";
        fb.innerHTML = `
          ❌ <strong>ตอบผิด</strong> (คุณเลือก: ${escapeHtml(chosenOpt?.text || "-")})<br>
          ✔️ <strong>คำตอบที่ถูกต้องคือ:</strong> ${escapeHtml(item.correctText || "-")}${expHtml}
        `;
      }
    });
    score = Math.round((correct / currentRenderedQuestions.length) * 10);
    teacherGraded = false;
  } else if (activeTopic.type === "written") {
    const textarea = document.getElementById('written-ans');
    answerText = textarea.value.trim();
    if (!answerText) {
      textarea.focus();
      return alert("กรุณาพิมพ์คำตอบก่อนส่งงาน");
    }
    textarea.disabled = true;
    score = teacherGraded ? (Number(prevItem?.score) || 0) : 10;

    if (activeTopic.writtenGuide) {
      const wFb = document.getElementById('written-feedback');
      wFb.classList.remove('hidden');
      wFb.innerHTML = `💡 <strong>แนวคำตอบสำหรับทบทวน:</strong> ${escapeHtml(activeTopic.writtenGuide)}`;
    }
  }

  const newProgress = { ...(currentUserData.progress || {}) };
  newProgress[activeTopic.id] = {
    ...(prevItem || {}),
    studied: true,
    completed: true,
    score,
    type: activeTopic.type,
    answer: answerText,
    teacherGraded,
    submittedAt: new Date().toISOString()
  };

  const totalScore = Object.values(newProgress).reduce((sum, item) => sum + (Number(item?.score) || 0), 0);

  if (submitBtn) submitBtn.disabled = true;
  try {
    await updateDoc(doc(db, "users", currentUsername), {
      progress: newProgress,
      totalScore
    });

    if (submitBtn) submitBtn.classList.add('hidden');
    alert(`บันทึกผลคะแนนเรียบร้อย! คุณได้ ${score} / 10 คะแนน (เลื่อนดูเฉลยและคำอธิบายด้านล่างได้เลย)`);
  } catch (err) {
    console.error("บันทึกคะแนนไม่สำเร็จ:", err);
    if (submitBtn) submitBtn.disabled = false;
    alert("เกิดข้อผิดพลาดในการบันทึกคะแนน กรุณาลองส่งใหม่อีกครั้ง");
  }
});

window.renderLeaderboard = function() {
  if (!currentUserData) return;
  const allTopics = getAllTopics();
  const totalTopicsCount = allTopics.length;
  const filterEl = document.getElementById('rank-filter');
  const filter = filterEl ? filterEl.value : "my-group";

  const myGroupList = allStudents
    .filter(s => s.classGroup === currentUserData.classGroup)
    .sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  const myRank = myGroupList.findIndex(s => s.username === currentUsername) + 1;

  const statRankEl = document.getElementById('stat-rank');
  if (statRankEl) {
    statRankEl.textContent = myRank > 0 ? `#${myRank}` : "-";
  }

  let filtered = [...allStudents];
  if (filter === "my-group") {
    filtered = filtered.filter(s => s.classGroup === currentUserData.classGroup);
  }
  filtered.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));

  const rankBodyEl = document.getElementById('rank-body');
  if (!rankBodyEl) return;

  rankBodyEl.innerHTML = filtered.map((s, idx) => {
    const progress = s.progress || {};
    const done = allTopics.filter(t => progress[t.id]?.completed).length;
    const pct = totalTopicsCount > 0 ? Math.round((done / totalTopicsCount) * 100) : 0;
    const isMe = s.username === currentUsername ? 'style="background:#eff6ff; font-weight:700;"' : '';
    const medalClass = idx < 3 ? `rank-medal rank-${idx + 1}` : 'rank-medal';

    return `
      <tr ${isMe}>
        <td><span class="${medalClass}">${idx + 1}</span></td>
        <td>${escapeHtml(s.displayName)}</td>
        <td>${pct}% (${done}/${totalTopicsCount})</td>
        <td><strong>${Number(s.totalScore) || 0}</strong></td>
      </tr>
    `;
  }).join('');
};
