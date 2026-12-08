import type { FirebaseOptions } from 'firebase/app';

// Firebase web config for online play, from Firebase console → Project settings → Your apps → Web app → SDK setup (Config).
// These values are not secret: access is controlled by firestore.rules.
// Until apiKey is filled in, vs Stockfish and Two players work and Online shows a setup notice.
export const FIREBASE_CONFIG: FirebaseOptions = {
  apiKey: 'AIzaSyDD4jzldvgIirpvOZQ5IArUtxsvuDL7VTc',
  authDomain: 'chess-eaef2.firebaseapp.com',
  projectId: 'chess-eaef2',
  storageBucket: 'chess-eaef2.firebasestorage.app',
  messagingSenderId: '114001747292',
  appId: '1:114001747292:web:797ec4070e79aa4342f599',
};
