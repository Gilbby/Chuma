import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import * as Device from "expo-device";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { api } from "./apiClient";
import { storage } from "@/src/utils/storage";

/**
 * Push notifications. The API sends a push for every in-app notification
 * (chuma-api push.service.js); this registers the device to receive them.
 *
 * Push needs a real build: Expo Go dropped remote push on Android, web has no
 * Expo push, and simulators get no token. All of those skip quietly, as does a
 * user who declines the permission - the in-app inbox still has everything.
 */

// Must match `channelId` in chuma-api push.service.js
const CHANNEL_ID = "default";
// The token this device last registered, so sign-out can unregister it.
const TOKEN_KEY = "chuma.push.token";

// Show alerts that arrive while the app is open, not only in the background.
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function pushSupported(): boolean {
  if (Platform.OS === "web") return false;
  if (!Device.isDevice) return false;
  return Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
}

/**
 * Ask for permission (once - the OS remembers a refusal) and register this
 * device's push token with the API. Safe to call on every launch: the token
 * can rotate, and the API treats a repeat as a refresh.
 */
export async function registerForPush(): Promise<void> {
  if (!pushSupported()) return;
  try {
    if (Platform.OS === "android") {
      // Android 13+ only shows the permission prompt once a channel exists.
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: "Chuma alerts",
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#075C3D",
      });
    }

    let { status, canAskAgain } = await Notifications.getPermissionsAsync();
    if (status !== "granted" && canAskAgain) {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== "granted") return;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });

    await api("/notifications/push-token", {
      method: "POST",
      body: { token, platform: Platform.OS },
    });
    await storage.setItem(TOKEN_KEY, token);
  } catch (e: any) {
    // Most often: no Firebase config in this build (Android), or offline.
    console.warn("[push] registration skipped:", e?.message ?? e);
  }
}

/**
 * Sign-out: stop this device getting the account's alerts. Call while the
 * auth token is still stored, since the API call needs it.
 */
export async function unregisterPush(): Promise<void> {
  const token = await storage.getItem(TOKEN_KEY, null as string | null);
  if (!token) return;
  try {
    await api("/notifications/push-token", { method: "DELETE", body: { token } });
  } catch {
    // Best effort: the next account to register this device takes the token
    // over on the server anyway.
  }
  await storage.removeItem(TOKEN_KEY);
}

/**
 * Drop the stored token without calling the API - for when the account is
 * already gone (deleted), so an unregister call would only get a 401.
 */
export async function forgetPushToken(): Promise<void> {
  await storage.removeItem(TOKEN_KEY);
}

/** Where a tapped notification opens. Every alert's actions live in the inbox. */
export function routeForNotification(_data: Record<string, unknown> | undefined): string {
  return "/notifications";
}
