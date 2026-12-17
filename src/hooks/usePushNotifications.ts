import { useEffect } from "react";
import { Platform } from "react-native";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";
import { registerForPush, routeForNotification } from "@/src/services/push";

// A tap is handled once, even if the tabs remount and the OS still reports it
// as the "last" response.
const handled = new Set<string>();

function openFromTap(response: Notifications.NotificationResponse | null) {
  if (!response) return;
  const id = response.notification.request.identifier;
  if (handled.has(id)) return;
  handled.add(id);
  const data = response.notification.request.content.data as Record<string, unknown>;
  router.push(routeForNotification(data) as never);
}

/**
 * Mount once a user is signed in (the tabs layout): registers this device for
 * push and opens the inbox when an alert is tapped - including the tap that
 * launched the app from closed.
 */
export function usePushNotifications() {
  useEffect(() => {
    if (Platform.OS === "web") return;

    registerForPush();

    // The app was launched by tapping a notification
    Notifications.getLastNotificationResponseAsync()
      .then(openFromTap)
      .catch(() => {});

    // Tapped while the app was running or in the background
    const sub = Notifications.addNotificationResponseReceivedListener(openFromTap);
    return () => sub.remove();
  }, []);
}
