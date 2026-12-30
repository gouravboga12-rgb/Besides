import bcrypt from 'bcryptjs';
import prisma from '../prisma';

interface CachedUserAuthState {
  status: string;
  tokenVersion: number;
  suspendedUntil: Date | null;
  chatRestrictedUntil: Date | null;
  expiresAt: number;
}

export interface CachedAppConfig {
  maps: {
    isEnabled: boolean;
    defaultRadiusMeters: number;
    minRadiusMeters: number;
    maxRadiusMeters: number;
    radiusOptions: Array<{
      id: string;
      label: string;
      radiusMeters: number;
      mapboxZoom: number;
      sortOrder: number;
    }>;
  };
  platform: {
    maintenanceMode: boolean;
    maintenanceMessage: string;
    minAppVersionIos: string;
    minAppVersionAndroid: string;
    maxVideoSizeMb: number;
    maxVideoDurationSec: number;
    maxReplyDurationSec: number;
    allowNewSignups: boolean;
    googleSignInEnabled: boolean;
    requireEmailVerification: boolean;
    chatServiceEnabled: boolean;
    chatMediaEnabled: boolean;
    chatGroupsEnabled: boolean;
    chatKeywordFilterEnabled: boolean;
    audiusEnabled: boolean;
    communityGuidelines: string;
    privacyPolicyContent: string;
    termsOfServiceContent: string;
    updatedAt: string | null;
  };
  algorithm: {
    id: string;
    name: string;
    forYouEnabled: boolean;
    likeWeight: number;
    replyWeight: number;
    shareWeight: number;
    viewWeight: number;
    recencyDecayHours: number;
    locationBoostWeight: number;
    diversityPenalty: number;
    preventDuplicates: boolean;
    explorationBoost: number;
    replyLikeWeight: number;
    replyFreshnessHours: number;
    replyRelevanceWeight: number;
    searchKeywordWeight: number;
    searchExactMatchBoost: number;
    searchFreshnessWeight: number;
    modelVersion: string;
  };
  expiresAt: number;
}

const userAuthCache = new Map<string, CachedUserAuthState>();
let appConfigCache: CachedAppConfig | null = null;

const USER_CACHE_TTL_MS = 15_000;
const APP_CONFIG_TTL_MS = 30_000;

export function invalidateUserAuthCache(userId?: string) {
  if (userId) {
    userAuthCache.delete(userId);
  } else {
    userAuthCache.clear();
  }
}

export function invalidateAppConfigCache() {
  appConfigCache = null;
}

export async function getCachedUserAuthState(userId: string): Promise<CachedUserAuthState | null> {
  const now = Date.now();
  const cached = userAuthCache.get(userId);
  if (cached && cached.expiresAt > now) {
    return cached;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      status: true,
      tokenVersion: true,
      suspendedUntil: true,
      chatRestrictedUntil: true,
    },
  });

  if (!user) return null;

  const entry: CachedUserAuthState = {
    status: user.status,
    tokenVersion: user.tokenVersion,
    suspendedUntil: user.suspendedUntil,
    chatRestrictedUntil: user.chatRestrictedUntil,
    expiresAt: now + USER_CACHE_TTL_MS,
  };
  userAuthCache.set(userId, entry);
  return entry;
}

export async function ensureDefaultPlatformConfigs() {
  await prisma.mapsConfig.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      isEnabled: true,
      defaultRadiusMeters: 100,
      minRadiusMeters: 100,
      maxRadiusMeters: 12000,
    },
  });

  const existingOptions = await prisma.mapsRadiusOption.count();
  if (existingOptions === 0) {
    const defaults = [
      { label: 'Within 100 m', radiusMeters: 100, mapboxZoom: 16.2, sortOrder: 1, isActive: true },
      { label: 'Within 200 m', radiusMeters: 200, mapboxZoom: 15.6, sortOrder: 2, isActive: true },
      { label: 'Within 1 km', radiusMeters: 1000, mapboxZoom: 14.3, sortOrder: 3, isActive: true },
      { label: 'Within 2 km', radiusMeters: 2000, mapboxZoom: 13.5, sortOrder: 4, isActive: true },
      { label: 'Within 5 km', radiusMeters: 5000, mapboxZoom: 12.2, sortOrder: 5, isActive: true },
      { label: 'Within 12 km', radiusMeters: 12000, mapboxZoom: 11.0, sortOrder: 6, isActive: true },
    ];
    for (const opt of defaults) {
      await prisma.mapsRadiusOption.upsert({
        where: { radiusMeters: opt.radiusMeters },
        update: {},
        create: opt,
      });
    }
  }

  await prisma.platformSetting.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      maintenanceMode: false,
      maintenanceMessage: 'Besides is undergoing scheduled maintenance. Please check back shortly.',
      minAppVersionIos: '1.0.0',
      minAppVersionAndroid: '1.0.0',
      maxVideoSizeMb: 100,
      maxVideoDurationSec: 180,
      maxReplyDurationSec: 10,
    },
  });

  const activeAlgo = await prisma.algorithmConfig.findFirst({ where: { isActive: true } });
  if (!activeAlgo) {
    await prisma.algorithmConfig.create({
      data: {
        name: 'Default Production Weights',
        likeWeight: 1.5,
        replyWeight: 2.5,
        shareWeight: 3.0,
        viewWeight: 0.2,
        recencyDecayHours: 48,
        locationBoostWeight: 1.2,
        diversityPenalty: 0.3,
        preventDuplicates: true,
        isActive: true,
      },
    });
  }

  const adminCount = await prisma.adminUser.count();
  if (adminCount === 0) {
    const initialPass = process.env.ADMIN_PASSKEY || '123456';
    const passwordHash = await bcrypt.hash(initialPass, 10);
    await prisma.adminUser.create({
      data: {
        email: 'admin@besides.app',
        fullName: 'Besides Super Admin',
        passwordHash,
        role: 'SUPER_ADMIN',
        isActive: true,
      },
    });
  }
}

export async function getCachedAppConfig(): Promise<CachedAppConfig> {
  const now = Date.now();
  if (appConfigCache && appConfigCache.expiresAt > now) {
    return appConfigCache;
  }

  let [maps, radiusOptions, platform, algorithm] = await Promise.all([
    prisma.mapsConfig.findUnique({ where: { id: 'default' } }),
    prisma.mapsRadiusOption.findMany({
      where: { isActive: true },
      orderBy: [{ radiusMeters: 'asc' }, { sortOrder: 'asc' }],
      select: { id: true, label: true, radiusMeters: true, mapboxZoom: true, sortOrder: true },
    }),
    prisma.platformSetting.findUnique({ where: { id: 'default' } }),
    prisma.algorithmConfig.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  if (!maps || !platform || !algorithm || radiusOptions.length === 0) {
    await ensureDefaultPlatformConfigs();
    [maps, radiusOptions, platform, algorithm] = await Promise.all([
      prisma.mapsConfig.findUnique({ where: { id: 'default' } }),
      prisma.mapsRadiusOption.findMany({
        where: { isActive: true },
        orderBy: [{ radiusMeters: 'asc' }, { sortOrder: 'asc' }],
        select: { id: true, label: true, radiusMeters: true, mapboxZoom: true, sortOrder: true },
      }),
      prisma.platformSetting.findUnique({ where: { id: 'default' } }),
      prisma.algorithmConfig.findFirst({
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
  }

  const savedDefault = maps?.defaultRadiusMeters ?? 100;
  const hasMatchingDefault = radiusOptions.some((o) => o.radiusMeters === savedDefault);
  const effectiveDefaultRadius = hasMatchingDefault
    ? savedDefault
    : (radiusOptions[0]?.radiusMeters ?? savedDefault);

  appConfigCache = {
    maps: {
      isEnabled: maps?.isEnabled ?? true,
      defaultRadiusMeters: effectiveDefaultRadius,
      minRadiusMeters: maps?.minRadiusMeters ?? 100,
      maxRadiusMeters: maps?.maxRadiusMeters ?? 12000,
      radiusOptions,
    },
    platform: {
      maintenanceMode: platform?.maintenanceMode ?? false,
      maintenanceMessage: platform?.maintenanceMessage ?? '',
      minAppVersionIos: platform?.minAppVersionIos ?? '1.0.0',
      minAppVersionAndroid: platform?.minAppVersionAndroid ?? '1.0.0',
      maxVideoSizeMb: platform?.maxVideoSizeMb ?? 100,
      maxVideoDurationSec: platform?.maxVideoDurationSec ?? 180,
      maxReplyDurationSec: platform?.maxReplyDurationSec ?? 10,
      allowNewSignups: platform?.allowNewSignups ?? true,
      googleSignInEnabled: platform?.googleSignInEnabled ?? true,
      requireEmailVerification: platform?.requireEmailVerification ?? false,
      chatServiceEnabled: platform?.chatServiceEnabled ?? true,
      chatMediaEnabled: platform?.chatMediaEnabled ?? true,
      chatGroupsEnabled: platform?.chatGroupsEnabled ?? true,
      chatKeywordFilterEnabled: platform?.chatKeywordFilterEnabled ?? true,
      audiusEnabled: platform?.audiusEnabled ?? true,
      communityGuidelines: platform?.communityGuidelines ?? '',
      privacyPolicyContent: platform?.privacyPolicyContent ?? '',
      termsOfServiceContent: platform?.termsOfServiceContent ?? '',
      updatedAt: platform?.updatedAt ? platform.updatedAt.toISOString() : null,
    },
    algorithm: {
      id: algorithm?.id ?? 'default',
      name: algorithm?.name ?? 'Default',
      forYouEnabled: algorithm?.forYouEnabled ?? true,
      likeWeight: algorithm?.likeWeight ?? 1.5,
      replyWeight: algorithm?.replyWeight ?? 2.5,
      shareWeight: algorithm?.shareWeight ?? 3.0,
      viewWeight: algorithm?.viewWeight ?? 0.2,
      recencyDecayHours: algorithm?.recencyDecayHours ?? 48,
      locationBoostWeight: algorithm?.locationBoostWeight ?? 1.2,
      diversityPenalty: algorithm?.diversityPenalty ?? 0.3,
      preventDuplicates: algorithm?.preventDuplicates ?? true,
      explorationBoost: algorithm?.explorationBoost ?? 1.4,
      replyLikeWeight: algorithm?.replyLikeWeight ?? 2.0,
      replyFreshnessHours: algorithm?.replyFreshnessHours ?? 72,
      replyRelevanceWeight: algorithm?.replyRelevanceWeight ?? 1.8,
      searchKeywordWeight: algorithm?.searchKeywordWeight ?? 2.0,
      searchExactMatchBoost: algorithm?.searchExactMatchBoost ?? 5.0,
      searchFreshnessWeight: algorithm?.searchFreshnessWeight ?? 0.8,
      modelVersion: algorithm?.modelVersion ?? 'rule-v2-pg',
    },
    expiresAt: now + APP_CONFIG_TTL_MS,
  };

  return appConfigCache;
}
