import { Platform } from 'react-native';
import { registerPushToken } from '../services/api';

const EAS_PROJECT_ID = '6d389e1f-06ab-41d8-8e8e-71df2afd3ff5';

let NotificationsMod: any = null;
let DeviceMod: any = null;

if (Platform.OS !== 'web') {
  try {
    NotificationsMod = require('expo-notifications');
    DeviceMod = require('expo-device');
    if (NotificationsMod?.setNotificationHandler) {
      NotificationsMod.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        }),
      });
    }
  } catch {
    NotificationsMod = null;
    DeviceMod = null;
  }
}

export const registerForDevicePushNotifications = async (): Promise<string | null> => {
  if (Platform.OS === 'web' || !NotificationsMod || !DeviceMod) {
    return null;
  }

  try {
    if (!DeviceMod.isDevice) {
      return null;
    }

    if (Platform.OS === 'android' && NotificationsMod.setNotificationChannelAsync) {
      await NotificationsMod.setNotificationChannelAsync('default', {
        name: 'Besides Alerts',
        importance: NotificationsMod.AndroidImportance?.MAX ?? 5,
        sound: 'default',
        vibrationPattern: [0, 220, 140, 220],
        lightColor: '#E0287D',
        enableVibrate: true,
      });
    }

    const existing = await NotificationsMod.getPermissionsAsync();
    let finalStatus = existing?.status;
    if (finalStatus !== 'granted') {
      const asked = await NotificationsMod.requestPermissionsAsync();
      finalStatus = asked?.status;
    }
    if (finalStatus !== 'granted') {
      return null;
    }

    const tokenRes = await NotificationsMod.getExpoPushTokenAsync({
      projectId: EAS_PROJECT_ID,
    });
    const token = tokenRes?.data;
    if (typeof token === 'string' && token.trim().length > 0) {
      await registerPushToken(token.trim()).catch(() => {});
      return token.trim();
    }
    return null;
  } catch {
    return null;
  }
};

export const subscribeToNotificationTap = (
  onTap: (data: Record<string, any>) => void
): (() => void) => {
  if (Platform.OS === 'web' || !NotificationsMod?.addNotificationResponseReceivedListener) {
    return () => {};
  }

  let handledInitial = false;
  try {
    NotificationsMod.getLastNotificationResponseAsync?.()
      .then((response: any) => {
        if (handledInitial) return;
        const data = response?.notification?.request?.content?.data;
        if (data && typeof data === 'object' && Object.keys(data).length > 0) {
          handledInitial = true;
          onTap(data);
        }
      })
      .catch(() => {});

    const sub = NotificationsMod.addNotificationResponseReceivedListener((response: any) => {
      const data = response?.notification?.request?.content?.data;
      if (data && typeof data === 'object') {
        onTap(data);
      }
    });

    return () => {
      try {
        sub?.remove?.();
      } catch {}
    };
  } catch {
    return () => {};
  }
};
