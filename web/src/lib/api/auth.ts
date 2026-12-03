import { apiRequest } from "./client";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface Registration extends Credentials {
  name: string;
}

export const register = (body: Registration) =>
  apiRequest<AuthUser>("/auth/register", { method: "POST", body });

export const login = (body: Credentials) =>
  apiRequest<AuthUser>("/auth/login", { method: "POST", body });

/** `credential` is the ID token Google Identity Services minted in-browser. */
export const loginWithGoogle = (body: { credential: string }) =>
  apiRequest<AuthUser>("/auth/google", { method: "POST", body });

export const logout = () =>
  apiRequest<{ signedOut: boolean }>("/auth/logout", { method: "POST" });

/** `locale` decides which language the email arrives in. */
export const requestPasswordReset = (body: { email: string; locale: string }) =>
  apiRequest<{ sent: boolean }>("/auth/forgot-password", {
    method: "POST",
    body,
  });

export const resetPassword = (body: {
  token: string;
  password: string;
  locale: string;
}) => apiRequest<{ reset: boolean }>("/auth/reset-password", {
  method: "POST",
  body,
});

/**
 * The signed-in user, or null.
 *
 * One request: the server answers with the user, renews an expired access
 * cookie from the refresh cookie when it can, or says null for a guest — all
 * as 200s. (Asking /me and then /refresh logged two 401s in the console on
 * every page a guest opened.)
 */
export const fetchSession = () =>
  apiRequest<AuthUser | null>("/auth/session", { method: "POST" });
