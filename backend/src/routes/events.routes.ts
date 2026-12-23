import { Router, Response } from 'express';
import prisma from '../prisma';
import { AuthenticatedRequest, optionalAuthenticateToken } from '../middleware/auth';

const router = Router();

const ALLOWED_EVENTS = new Set([
  'impression',
  'start',
  'watch_duration',
  'skip',
  'complete',
  'rewatch',
  'like',
  'save',
  'share',
  'follow',
  'reply_open',
  'reply_watch',
  'reply_create',
  'search_query',
  'search_click',
  'not_interested',
  'report',
]);

const ALLOWED_TARGETS = new Set(['video', 'reply', 'comment', 'user', 'search', 'hashtag']);

/**
 * Capture single or batched user interaction events for recommendation ranking.
 * Reports are stored for moderation and are never treated as ordinary negative preference signals.
 */
router.post('/track', optionalAuthenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId || null;
    const rawEvents = Array.isArray(req.body?.events) ? req.body.events : [req.body];
    const rows = rawEvents
      .slice(0, 50)
      .filter(
        (ev: any) =>
          ev &&
          typeof ev.eventType === 'string' &&
          ALLOWED_EVENTS.has(ev.eventType) &&
          typeof ev.targetId === 'string' &&
          ev.targetId.trim().length > 0
      )
      .map((ev: any) => ({
        userId,
        sessionId: typeof ev.sessionId === 'string' ? ev.sessionId.slice(0, 100) : null,
        targetType: ALLOWED_TARGETS.has(ev.targetType) ? ev.targetType : 'video',
        targetId: String(ev.targetId).slice(0, 200),
        eventType: ev.eventType,
        watchDuration:
          typeof ev.watchDuration === 'number' && Number.isFinite(ev.watchDuration)
            ? Math.max(0, ev.watchDuration)
            : null,
        videoDuration:
          typeof ev.videoDuration === 'number' && Number.isFinite(ev.videoDuration)
            ? Math.max(0, ev.videoDuration)
            : null,
        metadata:
          ev.metadata !== undefined
            ? typeof ev.metadata === 'string'
              ? ev.metadata.slice(0, 500)
              : JSON.stringify(ev.metadata).slice(0, 500)
            : null,
      }));

    if (rows.length > 0) {
      await prisma.interactionEvent.createMany({ data: rows });
    }

    return res.json({ success: true, recorded: rows.length });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || 'Failed to track events' });
  }
});

export default router;
