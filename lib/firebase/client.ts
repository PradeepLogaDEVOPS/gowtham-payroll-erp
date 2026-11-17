// Firebase client compatibility shim powered by local store / Supabase
import { getAuth, type Auth } from '@/lib/local/auth';
import { getFirestore, type Firestore } from '@/lib/local/firestore';
import { getStorage, type FirebaseStorage } from '@/lib/local/storage';

export const auth: Auth = getAuth();
export const db: Firestore = getFirestore();
export const storage: FirebaseStorage = getStorage();

export function isFirebaseConfigured(): boolean {
  return true;
}
