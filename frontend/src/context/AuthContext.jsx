import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import { auth, isFirebaseConfigured } from "../services/firebase";
import { loadSession } from "../services/session";
import { authApi } from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const signingIn = useRef(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setProfile(null);
        setLoading(false);
        return;
      }

      if (signingIn.current) return;
      try {
        const user = await loadSession("profile", fbUser);
        if (active && auth.currentUser === fbUser && !signingIn.current) setProfile(user);
      } catch {
        if (active && auth.currentUser === fbUser && !signingIn.current) setProfile(null);
      } finally {
        if (active) setLoading(false);
      }
    });

    return () => { active = false; unsubscribe(); };
  }, []);

  const login = async (email, password) => {
    if (!auth) throw new Error("Firebase is not configured.");
    signingIn.current = true;
    try {
      const {user} = await signInWithEmailAndPassword(auth, email, password);
      const account = await loadSession("login", user);
      if (auth.currentUser !== user) throw new Error("Your session changed. Please sign in again.");
      setProfile(account);
      return account;
    } finally {
      signingIn.current = false;
      setLoading(false);
    }
  };

  const registerMember = async (name, email, password) => {
    if (!auth) throw new Error("Firebase is not configured.");
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });
    const token = await cred.user.getIdToken(true);
    const res = await authApi.register(name, token);
    setProfile(res.data.user);
    return res.data.user;
  };

  const logout = async () => {
    if (auth) {
      await signOut(auth);
    }
    setProfile(null);
    setFirebaseUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        user: profile,
        loading,
        isConfigured: isFirebaseConfigured,
        login,
        registerMember,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}
