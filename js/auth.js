import { db, TEACHER_SECRET_CODE } from './firebase-config.js';
import { doc, getDoc, setDoc, updateDoc, increment } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

export async function hashPassword(password) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error("กรุณาเปิดเว็บไซต์ผ่าน HTTPS หรือ localhost");
  }
  const msgUint8 = new TextEncoder().encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

const USERNAME_REGEX = /^[a-z0-9._-]+$/;
let pendingRegistration = null;

// 1. เข้าสู่ระบบ
const loginForm = document.getElementById('view-login');
if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = loginForm.querySelector('button[type="submit"]');
    const username = document.getElementById('login-username').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;

    if (!USERNAME_REGEX.test(username)) {
      return alert("ชื่อผู้ใช้งานต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - เท่านั้น");
    }

    btn.disabled = true;
    try {
      const userRef = doc(db, "users", username);
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        return alert("ไม่พบชื่อผู้ใช้งานนี้ในระบบ กรุณาสมัครสมาชิกก่อน");
      }

      const userData = snap.data();
      const inputHash = await hashPassword(password);

      if (inputHash !== userData.passwordHash) {
        return alert("รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง");
      }

      const nowIso = new Date().toISOString();
      const updatePayload = {
        loginCount: increment(1),
        lastLogin: nowIso,
        lastActiveAt: nowIso
      };
      // เติมข้อมูลเข้าสู่ระบบครั้งแรกให้บัญชีเก่าที่ยังไม่มีฟิลด์นี้
      if (!userData.firstLogin) {
        updatePayload.firstLogin = userData.createdAt || nowIso;
      }

      await updateDoc(userRef, updatePayload);

      localStorage.setItem("currentUser", username);
      window.location.href = userData.role === "teacher" ? "teacher.html" : "student.html";
    } catch (err) {
      console.error(err);
      alert("เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล: " + err.message);
    } finally {
      btn.disabled = false;
    }
  });
}

// 2. สมัครสมาชิก ขั้นที่ 1
const regStep1Form = document.getElementById('view-register-1');
if (regStep1Form) {
  regStep1Form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = regStep1Form.querySelector('button[type="submit"]');
    const username = document.getElementById('reg-username').value.trim().toLowerCase();
    const password = document.getElementById('reg-password').value;

    if (!USERNAME_REGEX.test(username)) {
      return alert("ชื่อผู้ใช้งานใช้ได้เฉพาะภาษาอังกฤษ (a-z), ตัวเลข (0-9) และ . _ - เท่านั้น");
    }
    if (!password) {
      return alert("กรุณาตั้งรหัสผ่าน");
    }

    btn.disabled = true;
    try {
      const snap = await getDoc(doc(db, "users", username));
      if (snap.exists()) {
        return alert("ชื่อผู้ใช้งานนี้มีคนใช้แล้ว กรุณาเปลี่ยนเป็นชื่ออื่น");
      }
      const passwordHash = await hashPassword(password);
      pendingRegistration = { username, passwordHash };
      window.switchView('view-register-2');
    } catch (err) {
      console.error(err);
      alert("ตรวจสอบชื่อผู้ใช้ไม่สำเร็จ: " + err.message);
    } finally {
      btn.disabled = false;
    }
  });
}

// 3. สมัครสมาชิก ขั้นที่ 2
const regStep2Form = document.getElementById('view-register-2');
if (regStep2Form) {
  regStep2Form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingRegistration) {
      return window.switchView('view-register-1');
    }

    const btn = regStep2Form.querySelector('button[type="submit"]');
    const firstName = document.getElementById('reg-firstname').value.trim();
    const lastName = document.getElementById('reg-lastname').value.trim();
    const classGroup = document.getElementById('reg-class').value;
    const displayName = document.getElementById('reg-displayname').value.trim();
    const teacherCode = document.getElementById('reg-teacher-code').value.trim();

    if (!firstName || !lastName || !displayName) {
      return alert("กรุณากรอกข้อมูลให้ครบทุกช่อง");
    }

    let role = "student";
    if (teacherCode !== "") {
      if (teacherCode === TEACHER_SECRET_CODE) {
        role = "teacher";
      } else {
        return alert("รหัสลับครูผู้สอนไม่ถูกต้อง (นักเรียนให้เว้นว่างไว้)");
      }
    }

    btn.disabled = true;
    try {
      const nowIso = new Date().toISOString();
      await setDoc(doc(db, "users", pendingRegistration.username), {
        username: pendingRegistration.username,
        passwordHash: pendingRegistration.passwordHash,
        firstName,
        lastName,
        displayName,
        classGroup: role === "teacher" ? "ครูผู้สอน" : classGroup,
        role,
        progress: {},
        totalScore: 0,
        loginCount: 1,
        firstLogin: nowIso,
        lastLogin: nowIso,
        lastActiveAt: nowIso,
        totalTimeSeconds: 0,
        createdAt: nowIso
      });

      localStorage.setItem("currentUser", pendingRegistration.username);
      window.location.href = role === "teacher" ? "teacher.html" : "student.html";
    } catch (err) {
      console.error(err);
      alert("บันทึกข้อมูลไม่สำเร็จ: " + err.message);
    } finally {
      btn.disabled = false;
    }
  });
}

// 4. รีเซ็ตรหัสผ่านด้วยตนเอง
const resetForm = document.getElementById('view-reset');
if (resetForm) {
  resetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = resetForm.querySelector('button[type="submit"]');
    const username = document.getElementById('rst-username').value.trim().toLowerCase();
    const firstName = document.getElementById('rst-firstname').value.trim();
    const lastName = document.getElementById('rst-lastname').value.trim();
    const classGroup = document.getElementById('rst-class').value;
    const newPass = document.getElementById('rst-newpass').value;

    if (!newPass) return alert("กรุณากรอกรหัสผ่านใหม่");

    btn.disabled = true;
    try {
      const userRef = doc(db, "users", username);
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        return alert("ไม่พบชื่อผู้ใช้งานนี้ในระบบ");
      }

      const data = snap.data();
      if (data.firstName !== firstName || data.lastName !== lastName || data.classGroup !== classGroup) {
        return alert("ข้อมูลชื่อ-นามสกุล หรือกลุ่มเรียน ไม่ตรงกับที่ลงทะเบียนไว้");
      }

      const newHash = await hashPassword(newPass);
      await updateDoc(userRef, { passwordHash: newHash });
      alert("ตั้งรหัสผ่านใหม่สำเร็จ! กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่");
      resetForm.reset();
      window.switchView('view-login');
    } catch (err) {
      console.error(err);
      alert("รีเซ็ตรหัสผ่านไม่สำเร็จ: " + err.message);
    } finally {
      btn.disabled = false;
    }
  });
}
