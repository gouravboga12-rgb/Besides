import { Router, Response } from 'express';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';
import {
  createSlideRateLimiter,
  getBatchRelationshipMap,
  getBlockedUserIds,
} from '../services/follow.service';

const router = Router();
const nearbyLimiter = createSlideRateLimiter(45, 60_000);

// Haversine formula to calculate distance between two coordinates in meters
const calculateDistanceMeters = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c; // Distance in meters
};

// Toggle location visibility (Privacy control)
router.post('/visibility', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { enabled } = req.body;

    const profile = await prisma.userProfile.update({
      where: { userId },
      data: { locationVisibility: !!enabled },
    });

    return res.json({
      success: true,
      locationVisibility: profile.locationVisibility,
      message: profile.locationVisibility
        ? 'Location visibility enabled. Nearby users within 300m can now discover you.'
        : 'Location visibility disabled. You are hidden from nearby searches.',
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Update current user location (throttled) and fetch nearby users via SQL bounding box + Haversine
router.post('/nearby', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    if (!nearbyLimiter(`nearby:${userId}`)) {
      return res.status(429).json({ success: false, message: 'Too many location updates' });
    }
    const { latitude, longitude, address, city, state, country } = req.body;

    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ success: false, message: 'Latitude and longitude are required' });
    }

    const currentLat = parseFloat(latitude);
    const currentLon = parseFloat(longitude);
    if (!Number.isFinite(currentLat) || !Number.isFinite(currentLon)) {
      return res.status(400).json({ success: false, message: 'Valid latitude and longitude are required' });
    }

    const requestedRadius = Number(req.body?.radiusMeters);
    const MAX_RADIUS_METERS =
      Number.isFinite(requestedRadius) && requestedRadius >= 50
        ? Math.min(50000, requestedRadius)
        : 2000;

    // Skip redundant DB write if user moved < 15m within last 60s and didn't explicitly pass city/address
    const existingLoc = await prisma.userLocation.findUnique({ where: { userId } });
    const shouldWriteLoc =
      !existingLoc ||
      Boolean(address || city || state || country) ||
      Date.now() - existingLoc.updatedAt.getTime() > 60_000 ||
      calculateDistanceMeters(existingLoc.latitude, existingLoc.longitude, currentLat, currentLon) >= 15;

    if (shouldWriteLoc) {
      await prisma.userLocation.upsert({
        where: { userId },
        update: {
          latitude: currentLat,
          longitude: currentLon,
          ...(address !== undefined ? { address: address ? String(address).slice(0, 250) : null } : {}),
          ...(city !== undefined ? { city: city ? String(city).slice(0, 120) : null } : {}),
          ...(state !== undefined ? { state: state ? String(state).slice(0, 120) : null } : {}),
          ...(country !== undefined ? { country: country ? String(country).slice(0, 120) : null } : {}),
        },
        create: {
          userId,
          latitude: currentLat,
          longitude: currentLon,
          address: address ? String(address).slice(0, 250) : null,
          city: city ? String(city).slice(0, 120) : null,
          state: state ? String(state).slice(0, 120) : null,
          country: country ? String(country).slice(0, 120) : null,
        },
      });
    }

    // Check user's own visibility preference
    const currentUserProfile = await prisma.userProfile.findUnique({
      where: { userId },
    });

    const isVisible = currentUserProfile?.locationVisibility ?? false;
    const blockedIds = Array.from(await getBlockedUserIds(userId));

    // SQL Bounding-box pre-filter before running exact Haversine distance
    const latDelta = MAX_RADIUS_METERS / 111320;
    const cosLat = Math.max(0.2, Math.abs(Math.cos((currentLat * Math.PI) / 180)));
    const lonDelta = MAX_RADIUS_METERS / (111320 * cosLat);

    const otherUsers = await prisma.userLocation.findMany({
      where: {
        userId: { notIn: [userId, ...blockedIds] },
        latitude: { gte: currentLat - latDelta, lte: currentLat + latDelta },
        longitude: { gte: currentLon - lonDelta, lte: currentLon + lonDelta },
        user: {
          status: 'active',
          profile: {
            locationVisibility: true,
          },
        },
      },
      take: 100,
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            accountType: true,
            followerCount: true,
            followingCount: true,
            _count: { select: { videos: true } },
            profile: {
              select: {
                avatarUrl: true,
                bio: true,
              },
            },
            voiceBio: {
              select: {
                audioUrl: true,
                duration: true,
              },
            },
          },
        },
      },
    });

    const relMap = await getBatchRelationshipMap(
      userId,
      otherUsers.map((r) => r.user.id)
    );

    // Filter strictly within requested radius
    const nearbyUsers: any[] = [];

    for (const record of otherUsers) {
      const distance = calculateDistanceMeters(currentLat, currentLon, record.latitude, record.longitude);

      if (distance <= MAX_RADIUS_METERS) {
        const dLon = ((record.longitude - currentLon) * Math.PI) / 180;
        const y = Math.sin(dLon) * Math.cos((record.latitude * Math.PI) / 180);
        const x =
          Math.cos((currentLat * Math.PI) / 180) * Math.sin((record.latitude * Math.PI) / 180) -
          Math.sin((currentLat * Math.PI) / 180) * Math.cos((record.latitude * Math.PI) / 180) * Math.cos(dLon);
        const bearingRad = Math.atan2(y, x);
        const angleDegrees = ((bearingRad * 180) / Math.PI + 360) % 360;
        const rel = relMap.get(record.user.id);

        nearbyUsers.push({
          id: record.user.id,
          username: record.user.username,
          fullName: record.user.fullName,
          accountType: record.user.accountType,
          followerCount: record.user.followerCount,
          followingCount: record.user.followingCount,
          momentsCount: record.user._count.videos,
          city: record.city || record.state || null,
          avatarUrl: record.user.profile?.avatarUrl,
          bio: record.user.profile?.bio,
          voiceBio: record.user.voiceBio,
          relationshipStatus: rel?.status || 'NOT_FOLLOWING',
          requestId: rel?.requestId || null,
          isFollowing: Boolean(rel?.isFollowing),
          distanceMeters: Math.round(distance),
          relativeDistanceRatio: distance / MAX_RADIUS_METERS,
          angleDegrees: Math.round(angleDegrees),
          // Privacy protection: exact GPS coords are omitted from public response!
        });
      }
    }

    // Sort by closest first
    nearbyUsers.sort((a, b) => a.distanceMeters - b.distanceMeters);

    // Fetch published Reels tagged at/near the queried coordinates or matching city
    const cleanCity = typeof city === 'string' ? city.trim() : '';
    const videoLatDelta = Math.max(0.25, latDelta);
    const videoLonDelta = Math.max(0.25, lonDelta);
    const candidateVideos = await prisma.video.findMany({
      where: {
        status: 'published',
        mediaType: 'video',
        ...(blockedIds.length > 0 ? { userId: { notIn: blockedIds } } : {}),
        OR: [
          {
            latitude: { gte: currentLat - videoLatDelta, lte: currentLat + videoLatDelta },
            longitude: { gte: currentLon - videoLonDelta, lte: currentLon + videoLonDelta },
          },
          ...(cleanCity ? [{ locationName: { contains: cleanCity } }] : []),
        ],
      },
      take: 24,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            accountType: true,
            profile: { select: { avatarUrl: true } },
          },
        },
        _count: { select: { likes: true, comments: true } },
      },
    });

    const nearbyVideos = candidateVideos
      .filter((v) => v.user.accountType !== 'private' || v.userId === userId)
      .map((v) => {
        const distMeters =
          v.latitude !== null && v.longitude !== null
            ? Math.round(calculateDistanceMeters(currentLat, currentLon, v.latitude, v.longitude))
            : null;
        return {
          id: v.id,
          videoUrl: v.videoUrl,
          thumbnailUrl: v.thumbnailUrl || null,
          title: v.title || null,
          caption: v.caption,
          category: v.category,
          locationName: v.locationName || null,
          latitude: v.latitude,
          longitude: v.longitude,
          viewCount: v.viewCount,
          likeCount: v._count?.likes ?? v.likeCount ?? 0,
          commentCount: v._count?.comments ?? v.commentCount ?? 0,
          distanceMeters: distMeters,
          createdAt: v.createdAt,
          user: {
            id: v.user.id,
            username: v.user.username,
            fullName: v.user.fullName,
            avatarUrl: v.user.profile?.avatarUrl || null,
          },
        };
      })
      .filter((v) => v.distanceMeters === null || v.distanceMeters <= Math.max(MAX_RADIUS_METERS, 50000));

    return res.json({
      success: true,
      maxRadiusMeters: MAX_RADIUS_METERS,
      userLocationVisibility: isVisible,
      queriedLocation: {
        latitude: currentLat,
        longitude: currentLon,
        city: cleanCity || null,
        state: typeof state === 'string' && state.trim() ? state.trim() : null,
        country: typeof country === 'string' && country.trim() ? country.trim() : null,
        address: typeof address === 'string' && address.trim() ? address.trim() : null,
      },
      count: nearbyUsers.length,
      nearbyUsers,
      nearbyVideosCount: nearbyVideos.length,
      nearbyVideos,
    });
  } catch (error: any) {
    console.error('Nearby users error:', error);
    return res.status(500).json({ success: false, message: 'Failed to calculate nearby users' });
  }
});

// Local Places Discovery (Cafes, Restaurants, Tourist Places, Events)
router.get('/places', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const lat = parseFloat((req.query.lat as string) || '17.4435');
    const lng = parseFloat((req.query.lng as string) || '78.3772');
    const category = ((req.query.category as string) || 'cafe').trim();
    const query = ((req.query.q as string) || category).trim();

    if (process.env.GOOGLE_MAPS_API_KEY) {
      const gUrl =
        `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lng}` +
        `&radius=2000&keyword=${encodeURIComponent(query)}&key=${process.env.GOOGLE_MAPS_API_KEY}`;
      const gRes = await fetch(gUrl);
      const gData = (await gRes.json()) as any;
      const places = (gData.results || []).slice(0, 15).map((p: any) => ({
        id: p.place_id,
        name: p.name,
        category,
        address: p.vicinity || '',
        latitude: p.geometry?.location?.lat,
        longitude: p.geometry?.location?.lng,
        rating: p.rating || null,
        distanceMeters:
          p.geometry?.location?.lat && p.geometry?.location?.lng
            ? Math.round(calculateDistanceMeters(lat, lng, p.geometry.location.lat, p.geometry.location.lng))
            : null,
      }));
      return res.json({ success: true, source: 'google_places', places });
    }

    // Free OpenStreetMap Nominatim local discovery fallback
    const delta = 0.03;
    const viewbox = `${lng - delta},${lat + delta},${lng + delta},${lat - delta}`;
    const osmUrl =
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}` +
      `&viewbox=${viewbox}&bounded=1&limit=15`;
    const osmRes = await fetch(osmUrl, {
      headers: { 'User-Agent': 'BesidesSocialApp/1.0' },
    });
    const osmData = (await osmRes.json()) as any[];
    const places = (Array.isArray(osmData) ? osmData : []).map((p: any) => {
      const pLat = parseFloat(p.lat);
      const pLng = parseFloat(p.lon);
      return {
        id: String(p.place_id),
        name: (p.display_name || '').split(',')[0] || query,
        category,
        address: p.display_name || '',
        latitude: pLat,
        longitude: pLng,
        rating: null,
        distanceMeters: Math.round(calculateDistanceMeters(lat, lng, pLat, pLng)),
      };
    });
    places.sort((a, b) => (a.distanceMeters || 0) - (b.distanceMeters || 0));

    return res.json({ success: true, source: 'openstreetmap', places });
  } catch (error: any) {
    console.error('Places discovery error:', error);
    return res.status(500).json({ success: false, message: 'Failed to discover nearby places' });
  }
});

export default router;
