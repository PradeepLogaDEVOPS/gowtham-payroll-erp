export interface FirebaseApp {
  name: string;
  options: Record<string, any>;
}

const localApp: FirebaseApp = {
  name: '[DEFAULT-LOCAL]',
  options: {},
};

export function initializeApp(_config?: any): FirebaseApp {
  return localApp;
}

export function getApps(): FirebaseApp[] {
  return [localApp];
}

export function getApp(): FirebaseApp {
  return localApp;
}
