import { db, TEACHER_SECRET_CODE } from './firebase-config.js';
import { doc, getDoc, setDoc, updateDoc, increment } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ฟังก์ชันเข้ารหัสรหัสผ่านด้วย SHA-256
export async function hashPassword(password) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error("เบราว์เซอร์ต้องเปิดผ่าน HTTPS หรือ localhost เพื่อเข้ารหัสรหัสผ่าน");
  }
  const msgUint8 = new TextEncoder().encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

const USERNAME_REGEX = /^[a-z0-9._-]+$/;

// จัดการฟอร์มเข้าสู่ระบบ (ทำงานเฉพาะหน้า index.html)
const loginForm = document.getElementById('login-form');
if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = loginForm.querySelector('button[type="submit"]');
    const username = document.getElementById('login-username').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;

    if (!USERNAME_REGEX.test(username)) {
      return alert("ชื่อผู้ใช้งานไม่ถูกต้อง (ต้องเป็นตัวอักษรภาษาอังกฤษ ตัวเลข หรือ . _ - เท่านั้น)");
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const userRef = doc(db, "users", username);
      const snap = await getDoc(userRef);

      if (!snap.exists()) {
        return alert("ไม่พบชื่อผู้ใช้งานนี้ในระบบ กรุณาสมัครสมาชิกก่อน");
      }

      const userData = snap.data();
      const inputHash = await hashPassword(password);

      if (inputHash !== userData.passwordHash) {
        return alert("รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่");
      }

      // อัปเดตสถิติการเข้าใช้งาน
      await updateDoc(userRef, {
        loginCount: increment(1),
        lastLogin: new Date().toISOString()
      });

      localStorage.setItem("currentUser", username);
      window.location.href = userData.role === "teacher" ? "teacher.html" : "student.html";
    } catch (err) {
      console.error(err);
      alert(err.message || "เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล กรุณาตรวจสอบ Firestore Rules");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

// จัดการฟอร์มสมัครสมาชิก (ทำงานเฉพาะหน้า index.html)
const registerForm = document.getElementById('register-form');
if (registerForm) {
  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = registerForm.querySelector('button[type="submit"]');
    const username = document.getElementById('reg-username').value.trim().toLowerCase();
    const password = document.getElementById('reg-password').value;
    const firstName = document.getElementById('reg-firstname').value.trim();
    const lastName = document.getElementById('reg-lastname').value.trim();
    const displayName = document.getElementById('reg-displayname').value.trim();
    const classGroup = document.getElementById('reg-class').value;
    const teacherCode = document.getElementById('reg-teacher-code').value.trim();

    if (username.length < 3) return alert("Username ต้องมีอย่างน้อย 3 ตัวอักษร");
    if (!USERNAME_REGEX.test(username)) {
      return alert("Username ใช้ได้เฉพาะภาษาอังกฤษ (a-z), ตัวเลข (0-9) และเครื่องหมาย . _ - เท่านั้น (ห้ามเว้นวรรคหรือใส่ /)");
    }
    if (password.length < 4) return alert("รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร");
    if (!firstName || !lastName || !displayName) {
      return alert("กรุณากรอกชื่อจริง นามสกุล และชื่อแสดงให้ครบถ้วน");
    }

    let role = "student";
    if (teacherCode !== "") {
      if (teacherCode === TEACHER_SECRET_CODE) {
        role = "teacher";
      } else {
        return alert("รหัสลับครูผู้สอนไม่ถูกต้อง (หากเป็นนักเรียนให้เว้นช่องนี้ว่างไว้)");
      }
    }

    if (submitBtn) submitBtn.disabled = true;
    try {
      const userRef = doc(db, "users", username);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        return alert("ชื่อผู้ใช้งาน (Username) นี้ถูกใช้ไปแล้ว กรุณาใช้ชื่ออื่น");
      }

      const passwordHash = await hashPassword(password);
      await setDoc(userRef, {
        username,
        passwordHash,
        firstName,
        lastName,
        displayName,
        classGroup: role === "teacher" ? "ครูผู้สอน" : classGroup,
        role,
        progress: {},
        totalScore: 0,
        loginCount: 1,
        lastLogin: new Date().toISOString(),
        createdAt: new Date().toISOString()
      });

      alert(`สมัครสมาชิก (${role === "teacher" ? "ครูผู้สอน" : "นักเรียน"}) สำเร็จ!`);
      localStorage.setItem("currentUser", username);
      window.location.href = role === "teacher" ? "teacher.html" : "student.html";
    } catch (err) {
      console.error(err);
      alert(err.message || "สมัครสมาชิกไม่สำเร็จ กรุณาตรวจสอบการตั้งค่า Firestore");
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}