import { localStore, Timestamp, serverTimestamp } from './store';

export { Timestamp, serverTimestamp };

export interface DocumentData {
  [field: string]: any;
}

export interface Firestore {
  type: 'local-firestore';
}

const localFirestoreInstance: Firestore = {
  type: 'local-firestore',
};

export function getFirestore(_app?: any): Firestore {
  return localFirestoreInstance;
}

export interface CollectionReference {
  type: 'collection';
  id: string;
  path: string;
}

export interface DocumentReference {
  type: 'document';
  id: string;
  path: string;
  collectionName: string;
}

export function collection(
  _dbOrColl: any,
  collectionName: string,
  ..._more: string[]
): CollectionReference {
  return {
    type: 'collection',
    id: collectionName,
    path: collectionName,
  };
}

export function doc(
  _dbOrColl: any,
  collectionNameOrPath: string,
  ...pathSegments: string[]
): DocumentReference {
  let col = collectionNameOrPath;
  let id = pathSegments[0] ?? '';
  if (pathSegments.length === 0 && collectionNameOrPath.includes('/')) {
    const parts = collectionNameOrPath.split('/');
    col = parts[0];
    id = parts[1];
  }
  return {
    type: 'document',
    id,
    path: `${col}/${id}`,
    collectionName: col,
  };
}

export interface QueryConstraint {
  type: 'where' | 'orderBy' | 'limit' | 'startAfter';
  field?: string;
  op?: string;
  value?: any;
  direction?: 'asc' | 'desc';
  docSnap?: any;
}

export function where(field: string, op: string, value: any): QueryConstraint {
  return { type: 'where', field, op, value };
}

export function orderBy(field: string, direction: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { type: 'orderBy', field, direction };
}

export function limit(value: number): QueryConstraint {
  return { type: 'limit', value };
}

export function startAfter(docSnap: any): QueryConstraint {
  return { type: 'startAfter', docSnap };
}

export interface Query {
  type: 'query';
  collectionRef: CollectionReference;
  constraints: QueryConstraint[];
}

export function query(
  collectionRef: CollectionReference,
  ...constraints: QueryConstraint[]
): Query {
  return {
    type: 'query',
    collectionRef,
    constraints,
  };
}

export interface QueryDocumentSnapshot<T = DocumentData> {
  id: string;
  data: () => T;
  exists: () => boolean;
}

export interface QuerySnapshot<T = DocumentData> {
  docs: QueryDocumentSnapshot<T>[];
  empty: boolean;
  size: number;
  forEach: (callback: (result: QueryDocumentSnapshot<T>) => void) => void;
}

function evaluateQuery(target: CollectionReference | Query): DocumentData[] {
  const collectionName = target.type === 'collection' ? target.id : target.collectionRef.id;
  const constraints = target.type === 'query' ? target.constraints : [];

  const colObj = localStore.getCollection(collectionName);
  let docs: DocumentData[] = Object.entries(colObj).map(([id, data]) => ({
    id,
    ...data,
  }));

  // Apply where clauses
  for (const c of constraints) {
    if (c.type === 'where' && c.field && c.op !== undefined) {
      const { field, op, value } = c;
      docs = docs.filter((doc) => {
        const val = doc[field];
        if (op === '==') return val === value;
        if (op === '!=') return val !== value;
        if (op === 'in') return Array.isArray(value) && value.includes(val);
        if (op === '>') return val > value;
        if (op === '>=') return val >= value;
        if (op === '<') return val < value;
        if (op === '<=') return val <= value;
        return true;
      });
    }
  }

  // Apply orderBy clauses
  for (const c of constraints) {
    if (c.type === 'orderBy' && c.field) {
      const { field, direction } = c;
      docs.sort((a, b) => {
        const valA = a[field];
        const valB = b[field];
        if (valA === valB) return 0;
        if (valA === undefined || valA === null) return 1;
        if (valB === undefined || valB === null) return -1;

        let comp = 0;
        if (valA instanceof Timestamp && valB instanceof Timestamp) {
          comp = valA.toMillis() - valB.toMillis();
        } else if (typeof valA === 'string' && typeof valB === 'string') {
          comp = valA.localeCompare(valB, undefined, { sensitivity: 'accent' });
        } else {
          comp = valA > valB ? 1 : -1;
        }

        return direction === 'desc' ? -comp : comp;
      });
    }
  }

  // Apply startAfter cursor
  for (const c of constraints) {
    if (c.type === 'startAfter' && c.docSnap) {
      const targetId = c.docSnap.id;
      const idx = docs.findIndex((d) => d.id === targetId);
      if (idx !== -1) {
        docs = docs.slice(idx + 1);
      }
    }
  }

  // Apply limit
  for (const c of constraints) {
    if (c.type === 'limit' && typeof c.value === 'number') {
      docs = docs.slice(0, c.value);
    }
  }

  return docs;
}

export async function getDocs(target: CollectionReference | Query): Promise<QuerySnapshot> {
  const results = evaluateQuery(target);
  const docs: QueryDocumentSnapshot[] = results.map((d) => ({
    id: d.id,
    data: () => ({ ...d }),
    exists: () => true,
  }));

  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (cb) => docs.forEach(cb),
  };
}

export async function getCountFromServer(target: CollectionReference | Query): Promise<{
  data: () => { count: number };
}> {
  const results = evaluateQuery(target);
  return {
    data: () => ({ count: results.length }),
  };
}

export async function getDoc(docRef: DocumentReference): Promise<{
  id: string;
  exists: () => boolean;
  data: () => DocumentData | undefined;
}> {
  const data = localStore.getDoc(docRef.collectionName, docRef.id);
  return {
    id: docRef.id,
    exists: () => data !== null,
    data: () => (data ? { ...data } : undefined),
  };
}

export async function addDoc(
  collectionRef: CollectionReference,
  data: DocumentData
): Promise<DocumentReference> {
  const id = localStore.addDoc(collectionRef.id, data);
  return {
    type: 'document',
    id,
    path: `${collectionRef.id}/${id}`,
    collectionName: collectionRef.id,
  };
}

export async function updateDoc(
  docRef: DocumentReference,
  data: DocumentData
): Promise<void> {
  localStore.updateDoc(docRef.collectionName, docRef.id, data);
}

export async function setDoc(
  docRef: DocumentReference,
  data: DocumentData,
  options?: { merge?: boolean }
): Promise<void> {
  localStore.setDoc(docRef.collectionName, docRef.id, data, options?.merge === true);
}

export async function deleteDoc(docRef: DocumentReference): Promise<void> {
  localStore.deleteDoc(docRef.collectionName, docRef.id);
}

export interface Transaction {
  get: (docRef: DocumentReference) => Promise<{ exists: () => boolean; data: () => any }>;
  set: (docRef: DocumentReference, data: any, options?: { merge?: boolean }) => Transaction;
  update: (docRef: DocumentReference, data: any) => Transaction;
  delete: (docRef: DocumentReference) => Transaction;
}

export async function runTransaction(
  _db: any,
  updateFunction: (transaction: Transaction) => Promise<any>
): Promise<any> {
  const tx: Transaction = {
    get: async (docRef: DocumentReference) => getDoc(docRef),
    set: (docRef: DocumentReference, data: any, options?: { merge?: boolean }) => {
      setDoc(docRef, data, options);
      return tx;
    },
    update: (docRef: DocumentReference, data: any) => {
      updateDoc(docRef, data);
      return tx;
    },
    delete: (docRef: DocumentReference) => {
      deleteDoc(docRef);
      return tx;
    },
  };
  return await updateFunction(tx);
}

export interface WriteBatch {
  set(docRef: DocumentReference, data: DocumentData, options?: { merge?: boolean }): WriteBatch;
  update(docRef: DocumentReference, data: DocumentData): WriteBatch;
  delete(docRef: DocumentReference): WriteBatch;
  commit(): Promise<void>;
}

export function writeBatch(_db?: any): WriteBatch {
  const operations: Array<{
    type: 'set' | 'update' | 'delete';
    docRef: DocumentReference;
    data?: DocumentData;
    options?: { merge?: boolean };
  }> = [];

  const batch: WriteBatch = {
    set(docRef, data, options) {
      operations.push({ type: 'set', docRef, data, options });
      return batch;
    },
    update(docRef, data) {
      operations.push({ type: 'update', docRef, data });
      return batch;
    },
    delete(docRef) {
      operations.push({ type: 'delete', docRef });
      return batch;
    },
    async commit() {
      const byCol: Record<string, Array<{ id: string; data: any; merge?: boolean }>> = {};
      for (const op of operations) {
        if (op.type === 'set' || op.type === 'update') {
          if (!byCol[op.docRef.collectionName]) byCol[op.docRef.collectionName] = [];
          byCol[op.docRef.collectionName].push({
            id: op.docRef.id,
            data: op.data,
            merge: op.type === 'update' || op.options?.merge === true,
          });
        } else if (op.type === 'delete') {
          localStore.deleteDoc(op.docRef.collectionName, op.docRef.id);
        }
      }
      for (const [colName, items] of Object.entries(byCol)) {
        localStore.setBatchDocs(colName, items);
      }
    },
  };
  return batch;
}

export interface FirestoreDataConverter<T> {
  toFirestore: (modelObject: T) => DocumentData;
  fromFirestore: (snapshot: QueryDocumentSnapshot) => T;
}
