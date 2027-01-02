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
import { parseLegalSections, resolveLegalContent } from './utils/defaultLegalContent';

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

const renderLegalBodyHtml = (body: string) => {
  const blocks = String(body || '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const bulletLines = lines.filter((l) => /^[-•]\s+/.test(l));
      if (bulletLines.length === lines.length && bulletLines.length > 0) {
        const items = bulletLines
          .map((l) => `<li>${escapeHtml(l.replace(/^[-•]\s+/, ''))}</li>`)
          .join('');
        return `<ul class="legal-list">${items}</ul>`;
      }
      // Mixed paragraph + bullets inside a single block
      const out: string[] = [];
      let listBuf: string[] = [];
      const flushList = () => {
        if (listBuf.length > 0) {
          out.push(`<ul class="legal-list">${listBuf.map((li) => `<li>${escapeHtml(li)}</li>`).join('')}</ul>`);
          listBuf = [];
        }
      };
      for (const line of lines) {
        if (/^[-•]\s+/.test(line)) {
          listBuf.push(line.replace(/^[-•]\s+/, ''));
        } else {
          flushList();
          out.push(`<p>${escapeHtml(line)}</p>`);
        }
      }
      flushList();
      return out.join('');
    })
    .join('');
};

const renderLegalPage = (
  activeKey: 'terms' | 'privacy',
  title: string,
  subtitle: string,
  content: string,
  updatedAt: string | null
) => {
  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle);
  const sections = parseLegalSections(content);
  const sectionsHtml = sections
    .map(
      (sec, idx) => `
      <section class="legal-section">
        <h2><span class="sec-num">${idx + 1}</span><span>${escapeHtml(sec.heading)}</span></h2>
        ${renderLegalBodyHtml(sec.body)}
      </section>`
    )
    .join('');

  const updatedText = updatedAt
    ? `Last updated: ${new Date(updatedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`
    : 'Published by Besides';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — Besides</title>
  <link rel="icon" type="image/png" href="/site/assets/logo.png" />
  <style>
    :root { --pink: #E0287D; --violet: #7C3AED; --dark: #0B0718; --bg: #F8FAFC; --text: #0F172A; --muted: #475569; --border: #E2E8F0; }
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Inter, sans-serif; background: var(--bg); color: var(--text); line-height: 1.65; -webkit-font-smoothing: antialiased; }
    a { color: inherit; text-decoration: none; }
    .container { max-width: 1120px; margin: 0 auto; padding: 0 24px; }
    .navbar { position: sticky; top: 0; z-index: 50; background: rgba(255,255,255,0.92); backdrop-filter: blur(12px); border-bottom: 1px solid rgba(226,232,240,0.85); }
    .nav-inner { display: flex; align-items: center; justify-content: space-between; height: 68px; gap: 16px; }
    .brand { display: inline-flex; align-items: center; gap: 10px; font-weight: 900; font-size: 19px; color: var(--text); }
    .brand img { width: 32px; height: 32px; border-radius: 9px; object-fit: cover; }
    .nav-links { display: flex; align-items: center; gap: 6px; }
    .nav-link { padding: 7px 13px; border-radius: 9px; font-size: 14px; font-weight: 600; color: var(--muted); }
    .nav-link:hover { background: #F1F5F9; color: var(--text); }
    .btn-cta { padding: 9px 16px; border-radius: 11px; background: linear-gradient(135deg, var(--pink), var(--violet)); color: #fff; font-size: 13.5px; font-weight: 700; white-space: nowrap; }
    .hero { background: linear-gradient(180deg, rgba(11,7,24,0.82), rgba(11,7,24,0.9)), url('/site/assets/hero-bg.jpg') center/cover no-repeat, var(--dark); color: #fff; padding: 54px 0 58px; text-align: center; }
    .hero h1 { margin: 0 auto 10px; font-size: clamp(28px, 4vw, 40px); font-weight: 900; letter-spacing: -0.7px; }
    .hero p { margin: 0 auto 18px; max-width: 600px; color: #CBD5E1; font-size: 15.5px; }
    .updated-pill { display: inline-block; padding: 5px 13px; border-radius: 999px; background: rgba(124,58,237,0.22); border: 1px solid rgba(167,139,250,0.35); color: #E9D5FF; font-size: 12.5px; font-weight: 700; margin-bottom: 18px; }
    .switcher { display: inline-flex; gap: 6px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.14); padding: 5px; border-radius: 999px; }
    .switch-tab { padding: 8px 16px; border-radius: 999px; font-size: 13px; font-weight: 700; color: #CBD5E1; }
    .switch-tab.active { background: linear-gradient(135deg, var(--pink), var(--violet)); color: #fff; }
    .doc-wrap { max-width: 860px; margin: -28px auto 72px; padding: 0 20px; position: relative; z-index: 2; }
    .doc-card { background: #fff; border: 1px solid var(--border); border-radius: 22px; padding: 36px 38px; box-shadow: 0 18px 46px rgba(15,23,42,0.07); }
    .legal-section { padding: 20px 0; border-bottom: 1px solid #F1F5F9; }
    .legal-section:first-child { padding-top: 0; }
    .legal-section:last-child { border-bottom: none; padding-bottom: 0; }
    .legal-section h2 { display: flex; align-items: center; gap: 11px; margin: 0 0 10px; font-size: 19px; font-weight: 800; color: var(--text); }
    .sec-num { width: 26px; height: 26px; border-radius: 8px; background: rgba(224,40,125,0.1); color: var(--pink); font-size: 12.5px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .legal-section p { margin: 0 0 10px; color: #334155; font-size: 15px; }
    .legal-section p:last-child { margin-bottom: 0; }
    .legal-list { margin: 8px 0 10px; padding-left: 20px; color: #334155; font-size: 14.8px; }
    .legal-list li { margin-bottom: 6px; }
    .footer { background: var(--dark); color: #94A3B8; padding: 34px 0; font-size: 13.5px; }
    .footer-inner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    .footer-links { display: flex; flex-wrap: wrap; gap: 18px; }
    .footer a:hover { color: #fff; }
    @media (max-width: 720px) { .nav-links { display: none; } .doc-card { padding: 24px 20px; } }
  </style>
</head>
<body>
  <header class="navbar">
    <div class="container nav-inner">
      <a class="brand" href="/site/"><img src="/site/assets/logo.png" alt="Besides" /><span>Besides</span></a>
      <nav class="nav-links">
        <a class="nav-link" href="/site/">Home</a>
        <a class="nav-link" href="/site/features">Features</a>
        <a class="nav-link" href="/site/screenshots">Screenshots</a>
        <a class="nav-link" href="/site/about">About</a>
        <a class="nav-link" href="/site/contact">Contact</a>
      </nav>
      <a class="btn-cta" href="https://besides.co.in">Open Web App</a>
    </div>
  </header>
  <section class="hero">
    <div class="container">
      <div class="updated-pill">${escapeHtml(updatedText)}</div>
      <h1>${safeTitle}</h1>
      <p>${safeSubtitle}</p>
      <div class="switcher">
        <a class="switch-tab ${activeKey === 'terms' ? 'active' : ''}" href="/terms">Terms &amp; Conditions</a>
        <a class="switch-tab ${activeKey === 'privacy' ? 'active' : ''}" href="/privacy">Privacy Policy</a>
      </div>
    </div>
  </section>
  <main class="doc-wrap">
    <div class="doc-card">${sectionsHtml}</div>
  </main>
  <footer class="footer">
    <div class="container footer-inner">
      <span>&copy; ${new Date().getFullYear()} Besides. All rights reserved.</span>
      <div class="footer-links">
        <a href="/site/">Home</a>
        <a href="/terms">Terms &amp; Conditions</a>
        <a href="/privacy">Privacy Policy</a>
        <a href="/site/contact">Contact</a>
      </div>
    </div>
  </footer>
</body>
</html>`;
};

app.get('/terms', async (_req, res) => {
  try {
    const cfg = await getCachedAppConfig();
    const { terms } = resolveLegalContent(cfg.platform);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(
      renderLegalPage(
        'terms',
        'Terms & Conditions',
        'Clear rules and guidelines for using the Besides app and website.',
        terms,
        cfg.platform.updatedAt
      )
    );
  } catch {
    return res.status(500).send('Unable to load Terms & Conditions.');
  }
});

app.get('/privacy', async (_req, res) => {
  try {
    const cfg = await getCachedAppConfig();
    const { privacy } = resolveLegalContent(cfg.platform);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(
      renderLegalPage(
        'privacy',
        'Privacy Policy',
        'How Besides collects, protects, and lets you control your personal information.',
        privacy,
        cfg.platform.updatedAt
      )
    );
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
