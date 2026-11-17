/**
 * Qelanto Technologies - First-time Super Admin Provisioning Script
 * 
 * Usage:
 *   node scripts/provision-admin.mjs <user-uid> <admin-email> [displayName]
 * 
 * Example:
 *   node scripts/provision-admin.mjs dX8k2La901... admin@gowthamenterprises.com "Super Admin"
 * 
 * This script initializes the first Super Admin document in Firestore `users/{uid}`.
 * It connects using your .env.local configuration.
 */

import { initializeApp } from 'firebase/app';
import { getFirestore, doc, getDoc, setDoc, serverTimestamp, collection, getDocs, limit, query } from 'firebase/firestore';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Read .env.local
const envPath = path.join(__dirname, '..', '.env.local');
if (!fs.existsSync(envPath)) {
  console.error('Error: .env.local not found at', envPath);
  process.exit(1);
}

const envContent = fs.readFileSync(envPath, 'utf8');
const env = {};
for (const line of envContent.split('\n')) {
  const trimmed = line.trim();
  if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
    const idx = trimmed.indexOf('=');
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim();
    env[key] = val;
  }
}

if (!env.NEXT_PUBLIC_FIREBASE_API_KEY || env.NEXT_PUBLIC_FIREBASE_API_KEY === 'your-api-key-here') {
  console.error('\n❌ Firebase is not configured in .env.local yet.');
  console.error('Please add your actual Firebase project keys into .env.local first.\n');
  process.exit(1);
}

const firebaseConfig = {
  apiKey: env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const [,, uid, email, displayNameArg] = process.argv;

if (!uid || !email) {
  console.log(`
=============================================================
  Gowtham Enterprises — First-Time Super Admin Provisioner
  Developed by Qelanto Technologies
=============================================================

Usage:
  node scripts/provision-admin.mjs <UID> <EMAIL> [DISPLAY_NAME]

Example:
  node scripts/provision-admin.mjs aB1cD2eF3gH4 admin@gowthamenterprises.com "Super Admin"

Steps:
1. Create user in Firebase Console -> Authentication -> Add User.
2. Copy the generated User UID.
3. Run this command with the UID and Email.
`);
  process.exit(0);
}

const displayName = displayNameArg || 'Super Admin';

async function run() {
  console.log(`\nChecking Firestore for user ${uid} in project "${env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}"...`);
  
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  
  if (snap.exists()) {
    console.log(`⚠️ User document already exists for UID: ${uid}`);
    console.log(`Current Role: ${snap.data().role}`);
    console.log(`Status: ${snap.data().isActive ? 'Active' : 'Inactive'}`);
    process.exit(0);
  }

  // Provision Super Admin
  const adminDoc = {
    uid,
    email: email.toLowerCase().trim(),
    displayName,
    role: 'superAdmin',
    assignedClientIds: [],
    isActive: true,
    mfaEnabled: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: uid,
    updatedBy: uid,
  };

  await setDoc(userRef, adminDoc);
  
  console.log(`\n✅ SUCCESS: Super Admin profile provisioned!`);
  console.log(`-----------------------------------------------`);
  console.log(`UID:          ${uid}`);
  console.log(`Email:        ${email}`);
  console.log(`Display Name: ${displayName}`);
  console.log(`Role:         superAdmin`);
  console.log(`Status:       Active`);
  console.log(`-----------------------------------------------`);
  console.log(`You can now sign in at http://localhost:3000/login\n`);
  process.exit(0);
}

run().catch((err) => {
  console.error('\n❌ Provisioning failed:', err.message);
  process.exit(1);
});
