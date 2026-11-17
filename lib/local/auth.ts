import { LOCAL_DEMO_CREDENTIALS } from './seed';

export { LOCAL_DEMO_CREDENTIALS };

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  phoneNumber: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  providerId: string;
  getIdToken: () => Promise<string>;
}

export interface Auth {
  currentUser: User | null;
  type: 'local-auth';
}

type AuthListener = (user: User | null) => void;

class LocalAuthManager implements Auth {
  currentUser: User | null = null;
  type: 'local-auth' = 'local-auth';
  private listeners: Set<AuthListener> = new Set();

  constructor() {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('gowtham_erp_auth_user');
      const hasSession = document.cookie.includes('__session=');
      if (stored && hasSession) {
        try {
          const parsed = JSON.parse(stored);
          this.currentUser = this.createUser(parsed.uid, parsed.email, parsed.displayName);
        } catch {
          this.currentUser = null;
        }
      } else if (hasSession) {
        this.currentUser = this.createUser(
          'admin-local',
          LOCAL_DEMO_CREDENTIALS.email,
          'Gowtham Admin (Demo)'
        );
      }
    }
  }

  private createUser(uid: string, email: string, displayName: string): User {
    return {
      uid,
      email,
      displayName,
      photoURL: null,
      phoneNumber: null,
      emailVerified: true,
      isAnonymous: false,
      providerId: 'password',
      getIdToken: async () => 'local-admin-token',
    };
  }

  notify(): void {
    for (const listener of this.listeners) {
      listener(this.currentUser);
    }
  }

  subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    // Asynchronously emit current user like Firebase Auth
    setTimeout(() => {
      listener(this.currentUser);
    }, 0);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async signIn(email: string, pass: string): Promise<{ user: User }> {
    if (process.env.NODE_ENV === 'production') {
      const error: any = new Error('Local demo authentication is strictly forbidden in production.');
      error.code = 'auth/operation-not-allowed';
      throw error;
    }

    const inputEmail = email.trim().toLowerCase();
    const targetEmail = LOCAL_DEMO_CREDENTIALS.email.trim().toLowerCase();
    const targetPassword = LOCAL_DEMO_CREDENTIALS.password;

    // Reject invalid credentials
    if (inputEmail !== targetEmail || pass !== targetPassword) {
      const error: any = new Error('Incorrect email or password.');
      error.code = 'auth/invalid-credential';
      throw error;
    }

    const user = this.createUser('admin-local', targetEmail, 'Gowtham Admin (Demo)');
    this.currentUser = user;

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          'gowtham_erp_auth_user',
          JSON.stringify({
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
          })
        );
        const secure = window.location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `__session=local-admin-token; path=/; max-age=86400; SameSite=Strict${secure}`;
      } catch {
        // ignore
      }
    }

    this.notify();
    return { user };
  }

  async signOutUser(): Promise<void> {
    this.currentUser = null;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('gowtham_erp_auth_user');
        document.cookie = '__session=; path=/; max-age=0; SameSite=Strict';
      } catch {
        // ignore
      }
    }
    this.notify();
  }
}

const localAuthInstance = new LocalAuthManager();

export function getAuth(_app?: any): Auth {
  return localAuthInstance;
}

export async function signInWithEmailAndPassword(
  _auth: any,
  email: string,
  pass: string
): Promise<{ user: User }> {
  return localAuthInstance.signIn(email, pass);
}

export async function signOut(_auth?: any): Promise<void> {
  return localAuthInstance.signOutUser();
}

export function onAuthStateChanged(_auth: any, callback: AuthListener): () => void {
  return localAuthInstance.subscribe(callback);
}
