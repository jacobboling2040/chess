// Thin Firestore adapter. It keeps the method names the game code used inside the
// Claude artifact (db.doc(path).get/set/update/delete/onSnapshot, db.collection(path)
// .where/.orderBy/.limit/.onSnapshot) so the online module barely changed.
// Loaded with a dynamic import() only when someone opens the Online tab.
const V = '13.4.0';
const SDK = 'https://www.gstatic.com/firebasejs/' + V + '/';

export async function connect(config) {
  const [{initializeApp}, A, F] = await Promise.all([
    import(SDK + 'firebase-app.js'),
    import(SDK + 'firebase-auth.js'),
    import(SDK + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  const fs = F.getFirestore(app);
  // Local testing: open the page with ?emulator to use `firebase emulators:start` instead of the live project.
  if (new URLSearchParams(location.search).has('emulator')) {
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true});
    F.connectFirestoreEmulator(fs, '127.0.0.1', 8080);
  }

  // Anonymous sign-in: every visitor gets a stable uid in this browser.
  const uid = await new Promise((resolve, reject) => {
    const off = A.onAuthStateChanged(auth, u => {
      if (u) { off(); resolve(u.uid); }
    }, reject);
    A.signInAnonymously(auth).catch(e => { off(); reject(e); });
  });

  // Snapshot wrappers with the artifact's shape: `exists` is a boolean, data() a function.
  const wrapDoc = s => ({exists: s.exists(), id: s.id, data: () => s.data()});
  const wrapQuery = s => ({docs: s.docs.map(wrapDoc)});

  function doc(path) {
    const ref = F.doc(fs, path);
    return {
      _ref: ref,
      get: () => F.getDoc(ref).then(wrapDoc),
      set: (v, opts) => F.setDoc(ref, v, opts || {}),
      update: v => F.updateDoc(ref, v),
      delete: () => F.deleteDoc(ref),
      onSnapshot: (next, err) => F.onSnapshot(ref, s => next(wrapDoc(s)), err),
    };
  }

  function collection(path) {
    const base = F.collection(fs, path), parts = [];
    const q = {
      where: (f, op, v) => { parts.push(F.where(f, op, v)); return q; },
      orderBy: (f, dir) => { parts.push(F.orderBy(f, dir)); return q; },
      limit: n => { parts.push(F.limit(n)); return q; },
      get: () => F.getDocs(F.query(base, ...parts)).then(wrapQuery),
      onSnapshot: (next, err) => F.onSnapshot(F.query(base, ...parts), s => next(wrapQuery(s)), err),
    };
    return q;
  }

  // Transaction helper: fn receives {get(docWrapper), set(docWrapper, v), update(docWrapper, v)}.
  function transaction(fn) {
    return F.runTransaction(fs, async tx => fn({
      get: d => tx.get(d._ref).then(wrapDoc),
      set: (d, v) => { tx.set(d._ref, v); },
      update: (d, v) => { tx.update(d._ref, v); },
    }));
  }

  return {uid, db: {doc, collection, transaction}};
}
