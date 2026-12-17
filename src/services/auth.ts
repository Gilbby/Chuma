import { api } from "./apiClient";
import { setToken, clearToken } from "@/src/utils/authToken";
import { setCurrentUser, clearCurrentUser } from "@/src/utils/currentUser";
import { clearPendingOnboarding } from "@/src/utils/onboarding";
import { clearGroupDraft } from "@/src/utils/groupDraft";
import { clearLocalAuthPrefs } from "@/src/utils/biometrics";
import { resetBilling } from "./billing";
import { unregisterPush, forgetPushToken } from "./push";

export async function requestOtp(
  phone: string,
  mode: "signup" | "signin",
): Promise<{ devCode?: string }> {
  return api("/auth/request-otp", { method: "POST", body: { phone, mode }, auth: false });
}

export async function verifyOtp(
  phone: string,
  code: string,
  mode: "signup" | "signin",
): Promise<{ token: string; user: any; next: string }> {
  const res = await api<{ token: string; user: any; next: string }>(
    "/auth/verify-otp",
    { method: "POST", body: { phone, code, mode }, auth: false },
  );
  if (res.token) await setToken(res.token);
  if (res.user) await setCurrentUser(res.user);
  return res;
}

export async function setPin(pin: string) {
  return api("/auth/pin", { method: "POST", body: { pin } });
}

/**
 * Check the app PIN without changing it. Throws an ApiError whose `code` is
 * "no_pin" when the account never set one, "bad_pin" when it is wrong, and
 * "pin_locked" after too many wrong tries.
 */
export async function verifyPin(pin: string): Promise<boolean> {
  const res = await api<{ valid: boolean }>("/auth/verify-pin", {
    method: "POST",
    body: { pin },
  });
  return !!res?.valid;
}

export async function getMe() {
  const res = await api("/auth/me");
  if (res?.user) await setCurrentUser(res.user);
  return res;
}

export async function updateProfile(payload: {
  name?: string;
  avatar?: string;
  preferredPayment?: { method?: string; accountName?: string; accountNumber?: string };
}): Promise<any> {
  const res = await api<{ user: any }>("/auth/profile", { method: "PATCH", body: payload });
  if (res?.user) await setCurrentUser(res.user); // keep cached user fresh
  return res.user;
}

export async function logout() {
  // First, while the auth token is still here: the API call needs it.
  await unregisterPush();
  await clearToken();
  await clearCurrentUser();
  await clearPendingOnboarding();
  // An unfinished group carries its founder's group name and their officers'
  // phone numbers - it doesn't stay on the phone for whoever signs in next.
  await clearGroupDraft();
  // Biometric-enabled + hidden-balance are device-local, not per-account, so
  // wipe them too - otherwise the next account on this phone inherits them (a
  // fingerprint prompt for a reveal the new user never set up).
  await clearLocalAuthPrefs();
  // Detach the Play subscription from this phone's RevenueCat session, so the
  // next account to sign in here doesn't see (or extend) someone else's plan.
  await resetBilling();
}

export interface DeleteBlocker {
  type: "loan" | "savings" | "chair";
  groupName: string;
  message: string;
}

/**
 * Permanently delete the signed-in account (Play/Apple deletion requirement).
 * The backend refuses (409, code "has_obligations") while the user still holds
 * savings, owes a loan, or is a sole chairperson - the thrown ApiError then
 * carries `blockers` so the screen can list exactly what to settle. On success
 * the local session is cleared, exactly as on logout.
 */
export async function deleteAccount(): Promise<void> {
  // On 409 the ApiError carries `data.blockers`; let it propagate to the screen.
  await api("/auth/account", { method: "DELETE" });
  // The server deleted the account's push tokens with it; an unregister call
  // now would 401 and trip the session-expired redirect.
  await forgetPushToken();
  await logout();
}
