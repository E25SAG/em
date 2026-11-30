import { db, TEACHER_SECRET_CODE } from './firebase-config.js';
import { doc, getDoc, setDoc, updateDoc, increment } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ฟังก์ชันเข้ารหัสรหัสผ่านด้วย SHA-256
export async function hashPassword(password) {
  const msgUint8 = new TextEncoder().encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// จัดการฟอร์มเข้าสู่ระบบ (ทำงานเฉพาะหน้า index.html)
const loginForm = document.getElementById('login-form');
if (loginForm) {
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;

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
      if (userData.role === "teacher") {
        window.location.href = "teacher.html";
      } else {
        window.location.href = "student.html";
      }
    } catch (err) {
      console.error(err);
      alert("เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล กรุณาตรวจสอบ Firestore Rules");
    }
  });
}

// จัดการฟอร์มสมัครสมาชิก (ทำงานเฉพาะหน้า index.html)
const registerForm = document.getElementById('register-form');
if (registerForm) {
  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('reg-username').value.trim().toLowerCase();
    const password = document.getElementById('reg-password').value;
    const firstName = document.getElementById('reg-firstname').value.trim();
    const lastName = document.getElementById('reg-lastname').value.trim();
    const displayName = document.getElementById('reg-displayname').value.trim();
    const classGroup = document.getElementById('reg-class').value;
    const teacherCode = document.getElementById('reg-teacher-code').value.trim();

    if (username.length < 3) return alert("Username ต้องมีอย่างน้อย 3 ตัวอักษร");
    if (password.length < 4) return alert("รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร");

    let role = "student";
    if (teacherCode !== "") {
      if (teacherCode === TEACHER_SECRET_CODE) {
        role = "teacher";
      } else {
        return alert("รหัสลับครูผู้สอนไม่ถูกต้อง (หากเป็นนักเรียนให้เว้นช่องนี้ว่างไว้)");
      }
    }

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
      alert("สมัครสมาชิกไม่สำเร็จ กรุณาตรวจสอบการตั้งค่า Firestore");
    }
  });
}