import { Router, Request, Response } from 'express';
import { Readable } from 'stream';
import prisma from '../prisma';
import { getCachedAppConfig } from '../services/configCache';

const router = Router();

const AUDIUS_DISCOVERY_API = (process.env.AUDIUS_DISCOVERY_API || 'https://api.audius.co').replace(/\/$/, '');
const AUDIUS_APP_NAME = process.env.AUDIUS_APP_NAME || 'BesidesApp';
const FALLBACK_HOSTS = [
  'https://discoveryprovider.audius.co',
  'https://discoveryprovider2.audius.co',
  'https://discoveryprovider3.audius.co',
];

let cachedHost: { url: string; expiresAt: number } | null = null;
const trendingCache = new Map<string, { tracks: any[]; expiresAt: number }>();

async function getAudiusHost(): Promise<string> {
  if (cachedHost && cachedHost.expiresAt > Date.now()) {
    return cachedHost.url;
  }
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(AUDIUS_DISCOVERY_API, { signal: controller.signal });
    clearTimeout(t);
    if (resp.ok) {
      const json: any = await resp.json();
      const hosts: string[] = Array.isArray(json?.data) ? json.data : [];
      if (hosts.length > 0) {
        const picked = hosts[Math.floor(Math.random() * Math.min(hosts.length, 4))];
        cachedHost = { url: picked.replace(/\/$/, ''), expiresAt: Date.now() + 5 * 60 * 1000 };
        return cachedHost.url;
      }
    }
  } catch {
    // Fallback below
  }
  return FALLBACK_HOSTS[0];
}

function getStreamBaseUrl(req: Request): string {
  const envBase = process.env.BASE_URL;
  if (envBase && !envBase.includes('localhost')) {
    return envBase.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:5000';
  return `${proto}://${host}`;
}

function mapAudiusTrack(t: any, req: Request) {
  const rawId = String(t?.id || '');
  const id = `audius_${rawId}`;
  const baseUrl = getStreamBaseUrl(req);
  const coverUrl =
    t?.artwork?.['480x480'] ||
    t?.artwork?.['150x150'] ||
    t?.artwork?.['1000x1000'] ||
    null;

  return {
    id,
    rawId,
    title: String(t?.title || 'Untitled Track'),
    artist: String(t?.user?.name || t?.user?.handle || 'Unknown Artist'),
    duration: Number(t?.duration || 30),
    coverUrl,
    genre: String(t?.genre || 'Music'),
    playCount: Number(t?.play_count || 0),
    audioUrl: `${baseUrl}/api/music/stream/${encodeURIComponent(id)}`,
    streamPath: `/api/music/stream/${encodeURIComponent(id)}`,
    directStreamUrl: `${FALLBACK_HOSTS[0]}/v1/tracks/${encodeURIComponent(rawId)}/stream?app_name=${AUDIUS_APP_NAME}`,
    source: 'audius',
  };
}

// GET /api/music?q=...&genre=...&limit=30
router.get('/', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim();
    const genre = String(req.query.genre || '').trim();
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '20'), 10) || 20, 1), 50);

    // 1. Load platform Audius toggle + active local/featured tracks + disabled track IDs
    const [appCfg, allLocalTracks, disabledRows] = await Promise.all([
      getCachedAppConfig(),
      prisma.musicTrack.findMany({
        where: { isActive: true },
        orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
        take: 100,
      }),
      prisma.musicTrack.findMany({ where: { isActive: false }, select: { id: true } }),
    ]);
    const audiusEnabled = appCfg.platform.audiusEnabled !== false;
    const disabledIds = new Set(disabledRows.map((d) => d.id));
    const qLower = q.toLowerCase();
    const matchingDbTracks = qLower
      ? allLocalTracks.filter(
          (t) =>
            t.title.toLowerCase().includes(qLower) ||
            t.artist.toLowerCase().includes(qLower)
        )
      : allLocalTracks;
    const featuredTracks = matchingDbTracks
      .filter((t) => t.isFeatured)
      .map((t) => ({
        ...t,
        audioUrl: t.audioUrl || `${getStreamBaseUrl(req)}/api/music/stream/${encodeURIComponent(t.id)}`,
        source: t.id.startsWith('audius_') ? 'audius' : 'local',
      }));
    const localTracks = matchingDbTracks.filter((t) => !t.isFeatured).slice(0, 25);

    // 2. Fetch Audius tracks (trending or search) only when enabled in Admin Settings
    let audiusTracks: any[] = [];
    const cacheKey = `${q.toLowerCase()}|${genre.toLowerCase()}|${limit}`;
    const cached = trendingCache.get(cacheKey);

    if (!audiusEnabled) {
      audiusTracks = [];
    } else if (cached && cached.expiresAt > Date.now()) {
      audiusTracks = cached.tracks;
    } else {
      try {
        const host = await getAudiusHost();
        const url = q
          ? `${host}/v1/tracks/search?query=${encodeURIComponent(q)}&limit=${limit}&app_name=${AUDIUS_APP_NAME}`
          : `${host}/v1/tracks/trending?limit=${limit}${genre && genre.toLowerCase() !== 'all' && genre.toLowerCase() !== 'trending' ? `&genre=${encodeURIComponent(genre)}` : ''}&app_name=${AUDIUS_APP_NAME}`;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const resp = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (resp.ok) {
          const json: any = await resp.json();
          const list = Array.isArray(json?.data) ? json.data : [];
          audiusTracks = list
            .filter((t: any) => t?.id && t?.is_streamable !== false)
            .map((t: any) => mapAudiusTrack(t, req));
          trendingCache.set(cacheKey, {
            tracks: audiusTracks,
            expiresAt: Date.now() + (q ? 60 * 1000 : 5 * 60 * 1000),
          });
        }
      } catch (err) {
        console.warn('Audius fetch warning:', (err as any)?.message || err);
      }
    }

    // Merge without duplicates: Featured pinned tracks first -> Local custom -> Live Audius (excluding disabled)
    const featuredIds = new Set(featuredTracks.map((t) => t.id));
    const activeAudiusTracks = audiusTracks.filter(
      (t) => !disabledIds.has(t.id) && !featuredIds.has(t.id)
    );
    const seenIds = new Set([...featuredIds, ...activeAudiusTracks.map((t) => t.id)]);
    const mergedLocal = localTracks
      .filter((t) => !seenIds.has(t.id) && !t.id.startsWith('audius_'))
      .map((t) => ({ ...t, source: 'local' }));

    const tracks = [...featuredTracks, ...mergedLocal, ...activeAudiusTracks];
    return res.json({ success: true, audiusEnabled, tracks });
  } catch (error) {
    console.error('Fetch music tracks error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load music tracks' });
  }
});

// GET /api/music/stream/:id — CORS-safe audio proxy for Web <audio>, expo-av, and FFmpeg
router.get('/stream/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id || '').trim();
    let targetUrl = '';

    if (id.startsWith('audius_')) {
      const rawId = id.replace(/^audius_/, '');
      const host = await getAudiusHost();
      targetUrl = `${host}/v1/tracks/${encodeURIComponent(rawId)}/stream?app_name=${AUDIUS_APP_NAME}`;
    } else {
      const local = await prisma.musicTrack.findUnique({ where: { id } });
      if (!local?.audioUrl) {
        return res.status(404).json({ success: false, message: 'Track not found' });
      }
      targetUrl = local.audioUrl;
    }

    const headers: Record<string, string> = {};
    if (req.headers.range) {
      headers.Range = String(req.headers.range);
    }

    const upstream = await fetch(targetUrl, {
      headers,
      redirect: 'follow',
    });

    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status || 502).json({ success: false, message: 'Failed to stream audio' });
    }

    res.status(upstream.status === 206 ? 206 : 200);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

    if (!upstream.body) {
      return res.end();
    }

    const nodeStream = Readable.fromWeb(upstream.body as any);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502);
      res.end();
    });
    nodeStream.pipe(res);
  } catch (error) {
    console.error('Stream music error:', error);
    if (!res.headersSent) {
      return res.status(500).json({ success: false, message: 'Failed to stream audio' });
    }
    res.end();
  }
});

// POST /api/music/ensure — Upsert selected Audius track into Prisma MusicTrack
router.post('/ensure', async (req: Request, res: Response) => {
  try {
    const { id, title, artist, audioUrl, duration, coverUrl } = req.body || {};
    if (!id || !title) {
      return res.status(400).json({ success: false, message: 'id and title are required' });
    }

    const cleanId = String(id).slice(0, 120);
    const baseUrl = getStreamBaseUrl(req);
    const resolvedAudioUrl =
      audioUrl && String(audioUrl).startsWith('http')
        ? String(audioUrl)
        : `${baseUrl}/api/music/stream/${encodeURIComponent(cleanId)}`;

    const track = await prisma.musicTrack.upsert({
      where: { id: cleanId },
      update: {
        title: String(title).slice(0, 200),
        artist: String(artist || 'Unknown Artist').slice(0, 200),
        audioUrl: resolvedAudioUrl,
        duration: Number(duration) > 0 ? Number(duration) : 30,
        coverUrl: coverUrl ? String(coverUrl) : null,
      },
      create: {
        id: cleanId,
        title: String(title).slice(0, 200),
        artist: String(artist || 'Unknown Artist').slice(0, 200),
        audioUrl: resolvedAudioUrl,
        duration: Number(duration) > 0 ? Number(duration) : 30,
        coverUrl: coverUrl ? String(coverUrl) : null,
      },
    });

    return res.json({ success: true, track });
  } catch (error) {
    console.error('Ensure music track error:', error);
    return res.status(500).json({ success: false, message: 'Failed to save music track' });
  }
});

export default router;
