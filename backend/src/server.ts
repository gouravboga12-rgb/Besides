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
