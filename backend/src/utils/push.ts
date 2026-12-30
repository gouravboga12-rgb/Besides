import prisma from '../prisma';

export interface ExpoPushPayload {
  title: string;
  body: string;
  data?: Record<string, any>;
}

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

export const sendExpoPushToTokens = async (
  tokens: string[],
  payload: ExpoPushPayload
): Promise<void> => {
  try {
    const cleanTokens = Array.from(
      new Set(
        tokens
          .map((t) => String(t || '').trim())
          .filter((t) => t.startsWith('ExponentPushToken'))
      )
    );
    if (cleanTokens.length === 0) return;

    const title = String(payload.title || 'Besides').trim();
    const body = String(payload.body || '').trim();
    const data = payload.data || {};

    for (let i = 0; i < cleanTokens.length; i += 90) {
      const chunk = cleanTokens.slice(i, i + 90);
      void fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(
          chunk.map((to) => ({
            to,
            sound: 'default',
            channelId: 'default',
            priority: 'high',
            title,
            body,
            data,
          }))
        ),
      }).catch(() => {});
    }
  } catch {
    // Best-effort external push delivery; never break caller flow
  }
};

export const sendExpoPushToUsers = async (
  userIds: string[],
  payload: ExpoPushPayload
): Promise<void> => {
  try {
    const cleanIds = Array.from(
      new Set(userIds.map((id) => String(id || '').trim()).filter(Boolean))
    );
    if (cleanIds.length === 0) return;

    const users = await prisma.user.findMany({
      where: {
        id: { in: cleanIds },
        expoPushToken: { not: null },
      },
      select: { expoPushToken: true },
    });

    const tokens = users
      .map((u) => u.expoPushToken)
      .filter((t): t is string => Boolean(t));

    if (tokens.length > 0) {
      await sendExpoPushToTokens(tokens, payload);
    }
  } catch {
    // Best-effort external push delivery; never break caller flow
  }
};
