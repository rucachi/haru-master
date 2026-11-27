import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCqc5NUhytZnU41Ot6fKK_To8yGh1EP9Vo",
  authDomain: "haru-master.firebaseapp.com",
  projectId: "haru-master",
  storageBucket: "haru-master.firebasestorage.app",
  messagingSenderId: "122479863604",
  appId: "1:122479863604:web:07b333ad499052bc9b2761",
  measurementId: "G-Q24Q928VTC",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export { createUserWithEmailAndPassword, onAuthStateChanged, signInWithEmailAndPassword, signOut };
