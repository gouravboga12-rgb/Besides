import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import compression from 'compression';
import dotenv from 'dotenv';
import path from 'path';

import authRoutes from './routes/auth.routes';
import usersRoutes from './routes/users.routes';
import videosRoutes from './routes/videos.routes';
import likesRoutes from './routes/likes.routes';
import commentsRoutes from './routes/comments.routes';
import mapsRoutes from './routes/maps.routes';
import chatRoutes from './routes/chat.routes';
import exploreRoutes from './routes/explore.routes';
import musicRoutes from './routes/music.routes';
import storiesRoutes from './routes/stories.routes';
import adminRoutes from './routes/admin.routes';
import notificationsRoutes from './routes/notifications.routes';
import followRequestsRoutes from './routes/followRequests.routes';
import eventsRoutes from './routes/events.routes';
import publicRoutes from './routes/public.routes';
import { setupSocketHandlers } from './sockets/chat.socket';
import { backfillMissingUsernames } from './utils/backfillUsernames';
import { ensureDemoCreators } from './utils/ensureDemoCreators';
import { initDatabasePragmas } from './prisma';
import { initRecommendationIndexes } from './services/recommendation.service';
import { syncAllFollowCounters } from './services/follow.service';
import { ensureDefaultPlatformConfigs, getCachedAppConfig } from './services/configCache';
import { rewriteS3UrlsDeep } from './utils/s3';

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});

app.use(cors());
app.use(
  compression({
    filter: (req, res) => {
      if (req.path.startsWith('/api/music/stream')) return false;
      return compression.filter(req, res);
    },
  })
);
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Route legacy direct S3 URLs through AWS_S3_PUBLIC_URL (CloudFront) for existing media
app.use((_req, res, next) => {
  if (!process.env.AWS_S3_PUBLIC_URL) return next();
  const originalJson = res.json.bind(res);
  res.json = (body: any) => originalJson(rewriteS3UrlsDeep(body));
  return next();
});

app.locals.io = io;

// Prevent stale caching on dynamic feed, replies, stories, explore, user, follow-request, and admin endpoints
app.use(
  ['/api/videos', '/api/stories', '/api/admin', '/api/explore', '/api/users', '/api/follow-requests', '/api/notifications'],
  (req, res, next) => {
    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  }
);

// Serve uploaded media
const uploadsPath = path.resolve(process.env.UPLOAD_DIR || './uploads');
app.use('/uploads', express.static(uploadsPath));

// Helper to safely escape HTML for public legal pages
const escapeHtml = (input: string) =>
  String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const renderLegalPage = (title: string, content: string, updatedAt: string | null) => {
  const safeTitle = escapeHtml(title);
  const safeBody = escapeHtml(content).replace(/\n/g, '<br/>');
  const updatedText = updatedAt
    ? `Last updated: ${new Date(updatedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`
    : 'Published by Besides';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — Besides</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0B0616; color: #F1F5F9; line-height: 1.7; }
    .wrap { max-width: 820px; margin: 0 auto; padding: 48px 24px 80px; }
    .brand { display: inline-flex; align-items: center; gap: 10px; color: #FF2E93; font-weight: 800; font-size: 18px; letter-spacing: 0.5px; text-decoration: none; margin-bottom: 24px; }
    .card { background: #160D2A; border: 1px solid #2D1F4D; border-radius: 18px; padding: 32px; }
    h1 { margin: 0 0 8px; font-size: 28px; color: #FFFFFF; }
    .meta { font-size: 13px; color: #94A3B8; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #2D1F4D; }
    .content { font-size: 15px; color: #E2E8F0; white-space: pre-wrap; word-break: break-word; }
    .footer { margin-top: 28px; font-size: 13px; color: #64748B; text-align: center; }
    a { color: #00F0FF; }
  </style>
</head>
<body>
  <div class="wrap">
    <a href="https://besides.co.in" class="brand">BESIDES</a>
    <div class="card">
      <h1>${safeTitle}</h1>
      <div class="meta">${escapeHtml(updatedText)}</div>
      <div class="content">${safeBody}</div>
    </div>
    <div class="footer">
      <a href="/terms">Terms of Service</a> &nbsp;•&nbsp; <a href="/privacy">Privacy Policy</a> &nbsp;•&nbsp; <a href="https://besides.co.in">Back to Besides</a>
    </div>
  </div>
</body>
</html>`;
};

app.get('/terms', async (_req, res) => {
  try {
    const cfg = await getCachedAppConfig();
    const content =
      cfg.platform.termsOfServiceContent?.trim() ||
      'Welcome to Besides. By using our mobile application or website (https://besides.co.in), you agree to follow our community guidelines, respect intellectual property, and refrain from posting harmful, abusive, or unlawful content.\n\nWe reserve the right to moderate content, restrict messaging, or suspend accounts that violate these terms. For support or enquiries, contact us through the Besides app.';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(renderLegalPage('Terms of Service', content, cfg.platform.updatedAt));
  } catch {
    return res.status(500).send('Unable to load Terms of Service.');
  }
});

app.get('/privacy', async (_req, res) => {
  try {
    const cfg = await getCachedAppConfig();
    const content =
      cfg.platform.privacyPolicyContent?.trim() ||
      'Besides values your privacy. We collect only the information required to operate your account, deliver Reels, video replies, direct messages, and optional location-based discovery.\n\nPrivate messages and uploaded media are protected using encrypted transport and access controls. You may request account or data deletion at any time in your Settings screen inside the Besides app.';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(renderLegalPage('Privacy Policy', content, cfg.platform.updatedAt));
  } catch {
    return res.status(500).send('Unable to load Privacy Policy.');
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    app: 'Besides Social Video Platform',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

// Public cached app config (Maps 100m-12km radius options, platform limits, maintenance mode)
app.get('/api/app/config', async (_req, res) => {
  try {
    const cfg = await getCachedAppConfig();
    return res.json({ success: true, maps: cfg.maps, platform: cfg.platform });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Maintenance Mode middleware for user-facing /api/* routes (keeps admin, health, config open)
app.use('/api', async (req, res, next) => {
  try {
    const p = req.path || '';
    if (p.startsWith('/admin') || p.startsWith('/public') || p === '/health' || p === '/app/config') {
      return next();
    }
    const cfg = await getCachedAppConfig();
    if (cfg.platform.maintenanceMode) {
      return res.status(503).json({
        success: false,
        code: 'MAINTENANCE_MODE',
        message:
          cfg.platform.maintenanceMessage ||
          'Besides is undergoing scheduled maintenance. Please check back shortly.',
      });
    }
  } catch {
    // Fail open if config lookup transiently fails
  }
  return next();
});

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/videos', videosRoutes);
app.use('/api/likes', likesRoutes);
app.use('/api/comments', commentsRoutes);
app.use('/api/maps', mapsRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/explore', exploreRoutes);
app.use('/api/music', musicRoutes);
app.use('/api/stories', storiesRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/follow-requests', followRequestsRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/public', publicRoutes);

// Setup WebSockets & expose online user set to REST routes
const { onlineUserIds } = setupSocketHandlers(io);
app.locals.onlineUserIds = onlineUserIds;

// Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled server error:', err);
  res.status(500).json({ success: false, message: 'Internal server error', error: err.message });
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, async () => {
  await initDatabasePragmas();
  await initRecommendationIndexes();
  await ensureDefaultPlatformConfigs().catch((err) =>
    console.warn('Config seed warning:', err?.message || err)
  );
  console.log(`🚀 Besides Backend Server running on http://localhost:${PORT}`);
  console.log(`📡 Socket.IO Real-time service active on port ${PORT}`);
  void backfillMissingUsernames().then(() => {
    if (process.env.SKIP_DEMO_SEED !== '1') {
      void ensureDemoCreators();
    } else {
      void syncAllFollowCounters();
    }
  });
});

export { app, server, io };
