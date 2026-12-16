import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut as out, type User } from "firebase/auth";

/**
 * The issue board's Firebase project, so there is a single place where sign-in is configured.
 * Not a secret: it identifies the project. Who gets in is decided by the Worker, which accepts
 * one verified e-mail.
 */
const auth = getAuth(
  initializeApp({
    apiKey: "AIzaSyCcBw2edbq0x15csy4h4w_ZBZOGnpNvBro",
    authDomain: "issues-latam-tools.firebaseapp.com",
    projectId: "issues-latam-tools",
    appId: "1:997009996536:web:dee241748a0457cec0590d",
  }),
);

/**
 * Local development has no Google sign-in to lean on, so there the dashboard also takes the agent
 * token, kept for the tab only. It grants nothing the API would not grant that token anyway.
 */
const TOKEN_KEY = "lt.analytics.token";

export const pastedToken = () => sessionStorage.getItem(TOKEN_KEY);
export const pasteToken = (token: string) => sessionStorage.setItem(TOKEN_KEY, token);

export const watchUser = (cb: (user: User | null) => void) => onAuthStateChanged(auth, cb);
export const signIn = () => signInWithPopup(auth, new GoogleAuthProvider());

export async function signOut(): Promise<void> {
  sessionStorage.removeItem(TOKEN_KEY);
  await out(auth);
}

export async function bearer(): Promise<string | null> {
  return pastedToken() ?? (await auth.currentUser?.getIdToken()) ?? null;
}
