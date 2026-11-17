export interface FirebaseStorage {
  type: 'local-storage';
}

const localStorageInstance: FirebaseStorage = {
  type: 'local-storage',
};

export function getStorage(_app?: any): FirebaseStorage {
  return localStorageInstance;
}
