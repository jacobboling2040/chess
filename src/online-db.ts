// Thin Firestore adapter with a small, chainable API (db.doc(path).get/set/update/delete/onSnapshot,
// db.collection(path).where/.orderBy/.limit/.onSnapshot). Loaded with a dynamic import() only when
// someone opens the Online tab, so Firebase stays out of the main bundle.
import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, signInAnonymously, signInWithCredential, linkWithPopup, signOut, GoogleAuthProvider,
  type AuthError, type User,
} from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, doc as fsDoc, collection as fsCollection, getDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, getDocs, runTransaction,
  type DocumentData, type DocumentReference, type DocumentSnapshot, type QueryConstraint, type QuerySnapshot,
  type WhereFilterOp, type OrderByDirection, type SetOptions, type Unsubscribe,
} from 'firebase/firestore';

export interface Snap<T> { exists: boolean; id: string; data: () => T | undefined }
export interface QuerySnap<T> { docs: Snap<T>[] }
type OnError = (e: Error) => void;

export interface DocHandle<T> {
  readonly _ref: DocumentReference;
  get(): Promise<Snap<T>>;
  set(v: Partial<T>, opts?: SetOptions): Promise<void>;
  update(v: Partial<T> | Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  onSnapshot(next: (s: Snap<T>) => void, err?: OnError): Unsubscribe;
}

export interface QueryHandle<T> {
  where(field: string, op: WhereFilterOp, value: unknown): QueryHandle<T>;
  orderBy(field: string, dir?: OrderByDirection): QueryHandle<T>;
  limit(n: number): QueryHandle<T>;
  get(): Promise<QuerySnap<T>>;
  onSnapshot(next: (s: QuerySnap<T>) => void, err?: OnError): Unsubscribe;
}

export interface Tx {
  get<T>(d: DocHandle<T>): Promise<Snap<T>>;
  set<T>(d: DocHandle<T>, v: T): void;
  update<T>(d: DocHandle<T>, v: Partial<T>): void;
}

export interface Db {
  doc<T = DocumentData>(path: string): DocHandle<T>;
  collection<T = DocumentData>(path: string): QueryHandle<T>;
  transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R>;
}

export interface Connection { uid: string; db: Db; google: boolean }
let once: Promise<Connection> | null = null;
/** Connects once per page; bug reports and online play share the same app and sign-in. */
export function connect(config: FirebaseOptions): Promise<Connection> {
  once ??= open(config).catch((e: unknown) => { once = null; throw e; });
  return once;
}

/** Call straight from a click, once connected, or the browser blocks the pop-up. Reload the page afterwards. */
export async function signInGoogle(): Promise<void> {
  const auth = getAuth(getApp()), user = auth.currentUser;
  if (!user) throw new Error('Not connected');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await linkWithPopup(user, provider);   // same uid, so this browser's nickname, rating and games become the account's
  } catch (e) {
    const taken = (e as AuthError).code === 'auth/credential-already-in-use' ? GoogleAuthProvider.credentialFromError(e as AuthError) : null;
    if (!taken) throw e;
    await signInWithCredential(auth, taken);   // that Google account is already a player: become them
  }
  await auth.currentUser?.getIdToken(true);   // the rules read the Google identity from the token
}
export const signOutAccount = () => signOut(getAuth(getApp()));

async function open(config: FirebaseOptions): Promise<Connection> {
  // a retry after a failed sign-in reuses the app (and emulator wiring) from the first attempt
  const fresh = !getApps().length, app = fresh ? initializeApp(config) : getApp();
  const auth = getAuth(app);
  const fs = getFirestore(app);
  // Local testing: open the page with ?emulator to use `firebase emulators:start` instead of the live project.
  if (fresh && new URLSearchParams(location.search).has('emulator')) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(fs, '127.0.0.1', 8080);
  }

  // Anonymous sign-in: every visitor gets a stable uid in this browser. Only when nobody is saved here,
  // though: signing in anonymously over a Google player would sign them out.
  await auth.authStateReady();
  const user: User = auth.currentUser ?? (await signInAnonymously(auth)).user;
  const uid = user.uid, google = user.providerData.some(p => p.providerId === 'google.com');

  const wrapDoc = <T>(s: DocumentSnapshot): Snap<T> => ({ exists: s.exists(), id: s.id, data: () => s.data() as T | undefined });
  const wrapQuery = <T>(s: QuerySnapshot): QuerySnap<T> => ({ docs: s.docs.map(d => wrapDoc<T>(d)) });

  function doc<T>(path: string): DocHandle<T> {
    const ref = fsDoc(fs, path);
    return {
      _ref: ref,
      get: () => getDoc(ref).then(s => wrapDoc<T>(s)),
      set: (v, opts) => setDoc(ref, v as DocumentData, opts ?? {}),
      update: v => updateDoc(ref, v as DocumentData),
      delete: () => deleteDoc(ref),
      onSnapshot: (next, err) => onSnapshot(ref, s => next(wrapDoc<T>(s)), err),
    };
  }

  function collection<T>(path: string): QueryHandle<T> {
    const base = fsCollection(fs, path), parts: QueryConstraint[] = [];
    const q: QueryHandle<T> = {
      where: (f, op, v) => { parts.push(where(f, op, v)); return q; },
      orderBy: (f, dir) => { parts.push(orderBy(f, dir)); return q; },
      limit: n => { parts.push(limit(n)); return q; },
      get: () => getDocs(query(base, ...parts)).then(s => wrapQuery<T>(s)),
      onSnapshot: (next, err) => onSnapshot(query(base, ...parts), s => next(wrapQuery<T>(s)), err),
    };
    return q;
  }

  function transaction<R>(fn: (tx: Tx) => Promise<R>): Promise<R> {
    return runTransaction(fs, t => fn({
      get: d => t.get(d._ref).then(s => wrapDoc(s)),
      set: (d, v) => { t.set(d._ref, v as DocumentData); },
      update: (d, v) => { t.update(d._ref, v as DocumentData); },
    }));
  }

  return { uid, google, db: { doc, collection, transaction } };
}
