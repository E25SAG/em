import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA_pBQg0ij_br_flm2_Sa9Zhb2swCZFLf8",
  authDomain: "electrical-machines-lms.firebaseapp.com",
  projectId: "electrical-machines-lms",
  storageBucket: "electrical-machines-lms.firebasestorage.app",
  messagingSenderId: "973294974759",
  appId: "1:973294974759:web:feec352c16cd06cbf71b02",
  measurementId: "G-NVD5LF4TFV"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

// ลิงก์ Web App URL จาก Google Apps Script
export const SHEET_API_URL = "https://script.google.com/macros/s/AKfycbwsaunhWnR0MNKHySUc1uulw3sDKmdsz411Hx9v9zJvnpOMeeKeCTfzyg0iKwfmxym83Q/exec";

// รหัสลับสำหรับสมัครบัญชีครูผู้สอน (เปลี่ยนได้ตามต้องการ)
export const TEACHER_SECRET_CODE = "TEACHER30104";