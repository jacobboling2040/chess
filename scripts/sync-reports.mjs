// Moves reports from the in-app form (Firestore `reports`) into GitHub issues.
// Run by .github/workflows/sync-reports.yml. Needs:
//   FIREBASE_SERVICE_ACCOUNT  service account key JSON for the Firebase project
//   GITHUB_TOKEN, GITHUB_REPOSITORY  provided by Actions
// A report is marked with `issue` (its GitHub number) once filed, so reruns never file it twice.
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const { FIREBASE_SERVICE_ACCOUNT, FIRESTORE_EMULATOR_HOST, GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL = 'https://api.github.com' } = process.env;
const local = !!FIRESTORE_EMULATOR_HOST; // testing: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 plus a stub GITHUB_API_URL
if (!FIREBASE_SERVICE_ACCOUNT && !local) {
  console.log('FIREBASE_SERVICE_ACCOUNT is not set; nothing to sync.');
  process.exit(0);
}

initializeApp(local ? { projectId: 'demo-chess' } : { credential: cert(JSON.parse(FIREBASE_SERVICE_ACCOUNT)) });
const db = getFirestore();

// Firestore can't query "field is missing", so read the newest reports and skip filed ones.
const snap = await db.collection('reports').orderBy('created', 'desc').limit(100).get();
const pending = snap.docs.filter(d => d.get('issue') === undefined).reverse();
console.log(pending.length + ' new report(s).');

// Don't let one burst of reports flood the tracker.
const MAX_PER_RUN = 20;
const PER_REPORTER = 3;
const perUid = {};

const clean = s => String(s ?? '').replace(/@(?=\w)/g, '@​'); // no accidental @mentions

let filed = 0;
for (const d of pending) {
  if (filed >= MAX_PER_RUN) break;
  const r = d.data();
  perUid[r.uid] = (perUid[r.uid] ?? 0) + 1;
  if (perUid[r.uid] > PER_REPORTER) {
    await d.ref.update({ issue: 0, skipped: 'too many reports from one player in one run' });
    continue;
  }
  const bug = r.kind === 'bug';
  const body = [
    clean(r.body) || '_No description._',
    r.env ? '\n---\n' + clean(r.env) : '',
    '\n<sub>Sent from the in-app form · report `' + d.id + '`</sub>',
  ].join('\n');
  const res = await fetch(GITHUB_API_URL + '/repos/' + GITHUB_REPOSITORY + '/issues', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + GITHUB_TOKEN, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: clean(r.title).slice(0, 120), body, labels: [bug ? 'bug' : 'enhancement'] }),
  });
  if (!res.ok) {
    console.error('GitHub refused report ' + d.id + ': ' + res.status + ' ' + (await res.text()));
    process.exitCode = 1;
    break;
  }
  const issue = await res.json();
  await d.ref.update({ issue: issue.number, filed: Date.now() });
  console.log('Report ' + d.id + ' -> #' + issue.number);
  filed++;
}
