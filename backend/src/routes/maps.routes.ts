import { Router, Response } from 'express';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';

const router = Router();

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

// Update current user location and fetch nearby users within 300 meters
router.post('/nearby', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { latitude, longitude } = req.body;

    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ success: false, message: 'Latitude and longitude are required' });
    }

    const currentLat = parseFloat(latitude);
    const currentLon = parseFloat(longitude);
    const requestedRadius = Number(req.body?.radiusMeters);
    const MAX_RADIUS_METERS =
      Number.isFinite(requestedRadius) && requestedRadius >= 50
        ? Math.min(5000, requestedRadius)
        : 300;

    // Update current user's location
    await prisma.userLocation.upsert({
      where: { userId },
      update: { latitude: currentLat, longitude: currentLon, updatedAt: new Date() },
      create: { userId, latitude: currentLat, longitude: currentLon },
    });

    // Check user's own visibility preference
    const currentUserProfile = await prisma.userProfile.findUnique({
      where: { userId },
    });

    const isVisible = currentUserProfile?.locationVisibility ?? false;

    const blockedRows = await prisma.blockedUser.findMany({
      where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      select: { blockerId: true, blockedId: true },
    });
    const blockedIds = blockedRows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId));

    // Fetch all other users whose locationVisibility is strictly true (excluding blocked users)
    const otherUsers = await prisma.userLocation.findMany({
      where: {
        userId: { notIn: [userId, ...blockedIds] },
        user: {
          profile: {
            locationVisibility: true,
          },
        },
      },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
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

    // Filter strictly within requested radius
    const nearbyUsers: any[] = [];

    for (const record of otherUsers) {
      const distance = calculateDistanceMeters(currentLat, currentLon, record.latitude, record.longitude);

      if (distance <= MAX_RADIUS_METERS) {
        // Calculate bearing / relative angle for visual radar positioning
        const dLon = ((record.longitude - currentLon) * Math.PI) / 180;
        const y = Math.sin(dLon) * Math.cos((record.latitude * Math.PI) / 180);
        const x =
          Math.cos((currentLat * Math.PI) / 180) * Math.sin((record.latitude * Math.PI) / 180) -
          Math.sin((currentLat * Math.PI) / 180) * Math.cos((record.latitude * Math.PI) / 180) * Math.cos(dLon);
        const bearingRad = Math.atan2(y, x);
        const angleDegrees = ((bearingRad * 180) / Math.PI + 360) % 360;

        nearbyUsers.push({
          id: record.user.id,
          username: record.user.username,
          fullName: record.user.fullName,
          avatarUrl: record.user.profile?.avatarUrl,
          bio: record.user.profile?.bio,
          voiceBio: record.user.voiceBio,
          distanceMeters: Math.round(distance),
          relativeDistanceRatio: distance / MAX_RADIUS_METERS, // 0 to 1 for radar plot
          angleDegrees: Math.round(angleDegrees),
          // Privacy protection: exact GPS coords are omitted from public response!
        });
      }
    }

    // Sort by closest first
    nearbyUsers.sort((a, b) => a.distanceMeters - b.distanceMeters);

    return res.json({
      success: true,
      maxRadiusMeters: MAX_RADIUS_METERS,
      userLocationVisibility: isVisible,
      count: nearbyUsers.length,
      nearbyUsers,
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
