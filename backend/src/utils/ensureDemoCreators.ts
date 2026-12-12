import bcrypt from 'bcryptjs';
import prisma from '../prisma';
import { syncAllFollowCounters } from '../services/follow.service';

interface CreatorSeed {
  username: string;
  fullName: string;
  bio: string;
  avatarUrl: string;
  lat: number;
  lon: number;
  category: string;
  caption: string;
  videoUrl: string;
  thumbnailUrl: string;
  likeCount: number;
  commentCount: number;
  shareCount: number;
}

const CREATOR_SEEDS: CreatorSeed[] = [
  {
    username: 'city.after.dark',
    fullName: 'City After Dark',
    bio: 'Nightlapse & neon cityscapes across Hyderabad',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500',
    lat: 17.3736,
    lon: 78.5389,
    category: 'Travel',
    caption: 'Timelapse from my balcony. Phone + clip',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=800',
    likeCount: 2600,
    commentCount: 34,
    shareCount: 1200,
  },
  {
    username: 'rollerjune',
    fullName: 'Rollerjune',
    bio: 'Skate reels, gimbals & street motion',
    avatarUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=500',
    lat: 17.3728,
    lon: 78.5378,
    category: 'Fitness',
    caption: "Gimbal on wheels 🛹 hardest shot I've done",
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=800',
    likeCount: 2800,
    commentCount: 38,
    shareCount: 1100,
  },
  {
    username: 'theo.frames',
    fullName: 'Theo Frames',
    bio: 'Visual storyteller | Golden hour & salt flats',
    avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500',
    lat: 17.3741,
    lon: 78.5394,
    category: 'Travel',
    caption: 'Tripod gang. Sunset on the salt flats',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=800',
    likeCount: 2300,
    commentCount: 15,
    shareCount: 1300,
  },
  {
    username: 'nightshift.studio',
    fullName: 'Nightshift Studio',
    bio: 'Blue hour portraits & ambient edits',
    avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=500',
    lat: 17.3721,
    lon: 78.5369,
    category: 'Tech',
    caption: 'Blue hour portraits, no lights needed',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyBlazes.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=800',
    likeCount: 1800,
    commentCount: 24,
    shareCount: 820,
  },
  {
    username: 'lena.vale',
    fullName: 'Lena Vale',
    bio: 'DIY filmmaking & smartphone setups',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500',
    lat: 17.4438,
    lon: 78.3779,
    category: 'Tech',
    caption: 'Phone on a stack of books. Works every time',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=800',
    likeCount: 1200,
    commentCount: 18,
    shareCount: 640,
  },
  {
    username: 'dia.de.ana',
    fullName: 'Diana Ana',
    bio: 'Warm tones, candlelight & acoustic sessions',
    avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=500',
    lat: 17.3749,
    lon: 78.5401,
    category: 'Music',
    caption: 'Candlelight only – tried your trick!',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=800',
    likeCount: 3900,
    commentCount: 52,
    shareCount: 1800,
  },
  {
    username: 'maya.films',
    fullName: 'Maya Films',
    bio: 'Documentary & street moments',
    avatarUrl: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=500',
    lat: 17.4435,
    lon: 78.3772,
    category: 'Travel',
    caption: 'Shooting a full vlog on just a gimbal...',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=800',
    likeCount: 4820,
    commentCount: 15,
    shareCount: 1300,
  },
  {
    username: 'harshitha',
    fullName: 'Harshitha Rao',
    bio: 'Content Creator | Travel | Lifestyle ✨',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500',
    lat: 17.4443,
    lon: 78.3780,
    category: 'Travel',
    caption: 'Sunset vibes from the rooftop! ✨🌅 #travel #besides',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=800',
    likeCount: 4210,
    commentCount: 32,
    shareCount: 640,
  },
  {
    username: 'anusha',
    fullName: 'Anusha Sharma',
    bio: 'Foodie & wanderer 🍜✈️',
    avatarUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=500',
    lat: 17.4416,
    lon: 78.3768,
    category: 'Food',
    caption: 'Midnight street noodles hunt in town 🍜🔥 #food',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyBlazes.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=800',
    likeCount: 2890,
    commentCount: 19,
    shareCount: 310,
  },
  {
    username: 'priya',
    fullName: 'Priya Patel',
    bio: 'Music lover & dancer 💃',
    avatarUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=500',
    lat: 17.4432,
    lon: 78.3747,
    category: 'Music',
    caption: 'New choreography practice session 💃🎶 #dance',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=800',
    likeCount: 6150,
    commentCount: 41,
    shareCount: 920,
  },
  {
    username: 'rohith',
    fullName: 'Rohith Verma',
    bio: 'Photography & tech geek 📸',
    avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=500',
    lat: 17.4455,
    lon: 78.3756,
    category: 'Tech',
    caption: 'Testing low-light cinema lens after rain 📸',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=800',
    likeCount: 1450,
    commentCount: 11,
    shareCount: 210,
  },
  {
    username: 'vamsi',
    fullName: 'Vamsi Krishna',
    bio: 'Comedy sketches & vlogs 😂',
    avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=500',
    lat: 17.3729,
    lon: 78.5387,
    category: 'Fitness',
    caption: 'When everyone goes to the gym on Monday morning 😂',
    videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    thumbnailUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=800',
    likeCount: 3420,
    commentCount: 28,
    shareCount: 540,
  },
];

let hasEnsured = false;

export const ensureDemoCreators = async () => {
  if (hasEnsured) return;
  hasEnsured = true;

  try {
    const defaultPasswordHash = await bcrypt.hash('BesideDemo@2026', 10);
    let createdAny = false;
    const creatorIds: Record<string, string> = {};

    for (const c of CREATOR_SEEDS) {
      let user = await prisma.user.findUnique({ where: { username: c.username } });
      if (!user) {
        const email = `${c.username}@creators.besides.app`;
        user = await prisma.user.create({
          data: {
            username: c.username,
            email,
            fullName: c.fullName,
            passwordHash: defaultPasswordHash,
            isVerified: true,
            status: 'active',
            accountType: 'public',
            profile: {
              create: {
                bio: c.bio,
                avatarUrl: c.avatarUrl,
                locationVisibility: true,
                themePreference: 'dark',
              },
            },
            userLocation: {
              create: {
                latitude: c.lat,
                longitude: c.lon,
                address: 'Hyderabad, Telangana, India',
                city: 'Hyderabad',
                state: 'Telangana',
                country: 'India',
              },
            },
          },
        });
        createdAny = true;
      } else {
        // Ensure profile and location exist if the user was created without them
        await prisma.userProfile.upsert({
          where: { userId: user.id },
          update: {},
          create: {
            userId: user.id,
            bio: c.bio,
            avatarUrl: c.avatarUrl,
            locationVisibility: true,
            themePreference: 'dark',
          },
        });
        const existingLoc = await prisma.userLocation.findUnique({ where: { userId: user.id } });
        if (!existingLoc) {
          await prisma.userLocation.create({
            data: {
              userId: user.id,
              latitude: c.lat,
              longitude: c.lon,
              address: 'Hyderabad, Telangana, India',
              city: 'Hyderabad',
              state: 'Telangana',
              country: 'India',
            },
          });
        }
      }

      creatorIds[c.username] = user.id;

      const existingVideo = await prisma.video.findFirst({ where: { userId: user.id } });
      if (!existingVideo) {
        await prisma.video.create({
          data: {
            userId: user.id,
            videoUrl: c.videoUrl,
            thumbnailUrl: c.thumbnailUrl,
            caption: c.caption,
            category: c.category,
            mediaType: 'video',
            status: 'published',
            duration: 15,
            likeCount: c.likeCount,
            commentCount: 0,
            shareCount: c.shareCount,
            viewCount: c.likeCount * 4,
          },
        });
        createdAny = true;
      }
    }

    // Seed initial follow network among creators only on first bootstrap
    if (createdAny) {
      const pairs: [string, string][] = [
        ['rollerjune', 'city.after.dark'],
        ['city.after.dark', 'rollerjune'],
        ['theo.frames', 'city.after.dark'],
        ['maya.films', 'theo.frames'],
        ['harshitha', 'anusha'],
        ['anusha', 'harshitha'],
        ['harshitha', 'priya'],
        ['dia.de.ana', 'maya.films'],
        ['vamsi', 'rohith'],
      ];
      for (const [fName, tName] of pairs) {
        const fId = creatorIds[fName];
        const tId = creatorIds[tName];
        if (!fId || !tId || fId === tId) continue;
        await prisma.follow.upsert({
          where: { followerId_followingId: { followerId: fId, followingId: tId } },
          update: {},
          create: { followerId: fId, followingId: tId },
        });
      }
      await syncAllFollowCounters();
      console.log('Seeded real creator accounts and reels cleanly.');
    }
  } catch (err) {
    console.warn('ensureDemoCreators skipped/failed:', err);
  }
};
