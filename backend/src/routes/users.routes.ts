import { Router, Request, Response } from 'express';
import prisma from '../prisma';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth';
import { upload } from '../utils/upload';
import { uploadFileToStorage } from '../utils/s3';
import { normalizeUsername, validateUsername } from '../utils/username';
import { generateTokens } from './auth.routes';

const router = Router();

// Search users globally by @username or fullName (for Chat Compose, Group add, Explore)
router.get('/search', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const currentUserId = req.userId!;
    const rawQ = String(req.query.q || '').trim();
    const cleanHandle = normalizeUsername(rawQ);

    const blockedRows = await prisma.blockedUser.findMany({
      where: { OR: [{ blockerId: currentUserId }, { blockedId: currentUserId }] },
      select: { blockerId: true, blockedId: true },
    });
    const blockedIds = blockedRows.map((r) => (r.blockerId === currentUserId ? r.blockedId : r.blockerId));

    const users = await prisma.user.findMany({
      where: {
        id: { notIn: [currentUserId, ...blockedIds] },
        status: 'active',
        ...(rawQ
          ? {
              OR: [
                ...(cleanHandle ? [{ username: { contains: cleanHandle } }] : []),
                { fullName: { contains: rawQ } },
              ],
            }
          : {}),
      },
      take: 25,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        username: true,
        fullName: true,
        isVerified: true,
        profile: { select: { avatarUrl: true, bio: true } },
      },
    });

    return res.json({
      success: true,
      users: users.map((u) => ({
        id: u.id,
        username: u.username,
        fullName: u.fullName,
        isVerified: u.isVerified,
        avatarUrl: u.profile?.avatarUrl || null,
        bio: u.profile?.bio || '',
      })),
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Failed to search users' });
  }
});

// Get user profile by username or id
router.get('/:identifier', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { identifier } = req.params;
    const cleanHandle = normalizeUsername(identifier);
    const currentUserId = req.userId;

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ id: identifier }, ...(cleanHandle ? [{ username: cleanHandle }] : [])],
      },
      include: {
        profile: true,
        voiceBio: true,
        _count: {
          select: {
            followers: true,
            following: true,
            videos: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    let isFollowing = false;
    if (currentUserId && currentUserId !== user.id) {
      const follow = await prisma.follow.findUnique({
        where: {
          followerId_followingId: {
            followerId: currentUserId,
            followingId: user.id,
          },
        },
      });
      isFollowing = !!follow;
    }

    return res.json({
      success: true,
      user: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        profile: user.profile,
        voiceBio: user.voiceBio,
        stats: {
          videos: user._count.videos,
          audience: user._count.followers,
          interests: user._count.following,
        },
        isFollowing,
        isSelf: currentUserId === user.id,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Update profile details (including Unique User ID @username with uniqueness check & JWT refresh)
router.put('/profile', authenticateToken, upload.single('avatar'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { fullName, bio, themePreference, username } = req.body;
    let avatarUrl = req.body.avatarUrl;

    if (req.file) {
      avatarUrl = await uploadFileToStorage(req.file, 'avatars');
    }

    const userUpdates: { fullName?: string; username?: string } = {};
    if (fullName && String(fullName).trim().length >= 2) {
      userUpdates.fullName = String(fullName).trim();
    }

    if (username !== undefined) {
      const check = validateUsername(String(username));
      if (!check.valid) {
        return res.status(400).json({ success: false, message: check.reason });
      }
      const taken = await prisma.user.findFirst({
        where: { username: check.username, id: { not: userId } },
        select: { id: true },
      });
      if (taken) {
        return res.status(409).json({ success: false, message: 'This User ID is already taken' });
      }
      userUpdates.username = check.username;
    }

    if (Object.keys(userUpdates).length > 0) {
      await prisma.user.update({
        where: { id: userId },
        data: userUpdates,
      });
    }

    const updatedProfile = await prisma.userProfile.upsert({
      where: { userId },
      update: {
        bio: bio !== undefined ? bio : undefined,
        avatarUrl: avatarUrl !== undefined ? avatarUrl : undefined,
        themePreference: themePreference !== undefined ? themePreference : undefined,
      },
      create: {
        userId,
        bio: bio || '',
        avatarUrl: avatarUrl || '',
        themePreference: themePreference || 'dark',
      },
    });

    const refreshedUser = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, voiceBio: true },
    });

    const newTokens = refreshedUser
      ? generateTokens(refreshedUser.id, refreshedUser.username, refreshedUser.email)
      : null;

    return res.json({
      success: true,
      message: 'Profile updated successfully',
      profile: updatedProfile,
      ...(refreshedUser
        ? {
            user: {
              id: refreshedUser.id,
              fullName: refreshedUser.fullName,
              username: refreshedUser.username,
              email: refreshedUser.email,
              profile: refreshedUser.profile,
              voiceBio: refreshedUser.voiceBio,
            },
          }
        : {}),
      ...(newTokens ? { tokens: newTokens } : {}),
    });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ success: false, message: 'This User ID is already taken' });
    }
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Update "Your Note" & Live Location Visibility
router.put('/note', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { note, locationLive } = req.body || {};

    const updatedProfile = await prisma.userProfile.upsert({
      where: { userId },
      update: {
        statusNote: note !== undefined ? String(note) : undefined,
        locationVisibility: locationLive !== undefined ? Boolean(locationLive) : undefined,
      },
      create: {
        userId,
        statusNote: note ? String(note) : '',
        locationVisibility: Boolean(locationLive),
      },
    });

    return res.json({
      success: true,
      statusNote: updatedProfile.statusNote,
      locationVisibility: updatedProfile.locationVisibility,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to update note' });
  }
});

// Upload or replace Voice Bio (Strict max 30s)
router.post('/voice-bio', authenticateToken, upload.single('audio'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const duration = parseFloat(req.body.duration || '0');

    if (duration > 30.5) {
      return res.status(400).json({ success: false, message: 'Voice Bio duration cannot exceed 30 seconds' });
    }

    let audioUrl = req.body.audioUrl;
    if (req.file) {
      audioUrl = await uploadFileToStorage(req.file, 'voice');
    }

    if (!audioUrl) {
      return res.status(400).json({ success: false, message: 'Audio file or audio URL is required' });
    }

    const voiceBio = await prisma.voiceBio.upsert({
      where: { userId },
      update: {
        audioUrl,
        duration: duration || 7.0,
        waveform: req.body.waveform || JSON.stringify([0.2, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.3]),
      },
      create: {
        userId,
        audioUrl,
        duration: duration || 7.0,
        waveform: req.body.waveform || JSON.stringify([0.2, 0.5, 0.8, 0.6, 0.9, 0.4, 0.7, 0.3]),
      },
    });

    return res.json({
      success: true,
      message: 'Voice Bio saved successfully',
      voiceBio,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Failed to upload voice bio' });
  }
});

// Delete Voice Bio
router.delete('/voice-bio', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.userId!;
    await prisma.voiceBio.deleteMany({
      where: { userId },
    });
    return res.json({ success: true, message: 'Voice Bio deleted' });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Follow / Unfollow User
router.post('/:id/follow', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const followerId = req.userId!;
    const followingId = req.params.id;

    if (followerId === followingId) {
      return res.status(400).json({ success: false, message: 'You cannot follow yourself' });
    }

    const existingFollow = await prisma.follow.findUnique({
      where: {
        followerId_followingId: { followerId, followingId },
      },
    });

    if (existingFollow) {
      await prisma.follow.delete({
        where: { id: existingFollow.id },
      });
      return res.json({ success: true, isFollowing: false, message: 'Unfollowed successfully' });
    } else {
      await prisma.follow.create({
        data: { followerId, followingId },
      });
      return res.json({ success: true, isFollowing: true, message: 'Followed successfully' });
    }
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Get user videos / moments (strictly isolated to the target user by id or @username)
router.get('/:id/videos', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const cleanHandle = normalizeUsername(id);
    const targetUser = await prisma.user.findFirst({
      where: { OR: [{ id }, ...(cleanHandle ? [{ username: cleanHandle }] : [])] },
      select: { id: true },
    });
    if (!targetUser) {
      return res.json({ success: true, videos: [] });
    }

    const videos = await prisma.video.findMany({
      where: { userId: targetUser.id, status: 'published' },
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            fullName: true,
            profile: true,
          },
        },
        _count: {
          select: { likes: true, comments: true },
        },
      },
    });

    return res.json({ success: true, videos });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// Get videos liked by target user (strictly isolated to that account)
router.get('/:id/liked', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const cleanHandle = normalizeUsername(id);
    const targetUser = await prisma.user.findFirst({
      where: { OR: [{ id }, ...(cleanHandle ? [{ username: cleanHandle }] : [])] },
      select: { id: true },
    });
    if (!targetUser) {
      return res.json({ success: true, videos: [] });
    }

    const likes = await prisma.videoLike.findMany({
      where: { userId: targetUser.id },
      orderBy: { createdAt: 'desc' },
      include: {
        video: {
          include: {
            user: {
              select: {
                id: true,
                username: true,
                fullName: true,
                profile: true,
              },
            },
          },
        },
      },
    });

    return res.json({
      success: true,
      videos: likes.map((l) => l.video).filter((v) => v && v.status === 'published'),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

export default router;
