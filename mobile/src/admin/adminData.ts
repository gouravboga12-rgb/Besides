export type AdminNavId =
  | 'dashboard'
  | 'users'
  | 'videos'
  | 'replies_comments'
  | 'voice_bios'
  | 'feed_algo'
  | 'explore_tags'
  | 'chat'
  | 'maps'
  | 'music_filters'
  | 'reports'
  | 'notifications'
  | 'analytics'
  | 'website'
  | 'admin_staff'
  | 'legal_policies'
  | 'settings';

export type UserStatus = 'active' | 'suspended' | 'blocked';

export interface AdminUserRecord {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phone?: string;
  avatarUrl: string;
  status: UserStatus;
  isVerified: boolean;
  isReported: boolean;
  isFakeSuspect: boolean;
  audience: number;
  interests: number;
  moments: number;
  replies: number;
  joinedAt: string;
  lastActive: string;
  location: string;
  reportReason?: string;
}

export interface AdminVideoRecord {
  id: string;
  title: string;
  creator: string;
  username: string;
  thumbnailUrl: string;
  videoUrl?: string;
  category: string;
  hashtags: string[];
  duration: string;
  durationSec?: number;
  views: number;
  likes: number;
  comments: number;
  replies: number;
  shares: number;
  completionRate: number;
  isFeatured?: boolean;
  status: 'published' | 'reported' | 'restricted' | 'removed';
  reportReason?: string;
  uploadedAt: string;
}

export interface AdminVoiceBioRecord {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  durationSec: number;
  plays: number;
  status: 'active' | 'reported' | 'removed';
  reportReason?: string;
  updatedAt: string;
}

export interface AdminChatReport {
  id: string;
  chatType: 'Direct Message' | 'Group Chat';
  reportedUser: string;
  reportedBy: string;
  snippet: string;
  reason: 'Spam' | 'Harassment' | 'Inappropriate Content' | 'Scam Link';
  status: 'pending' | 'restricted' | 'resolved';
  timestamp: string;
}

export interface AdminMusicTrack {
  id: string;
  title: string;
  artist: string;
  genre: string;
  duration: string;
  uses: number;
  licensed: boolean;
  active: boolean;
}

export interface AdminFilterItem {
  id: string;
  name: string;
  category: string;
  uses: number;
  active: boolean;
}

export interface AdminComplaint {
  id: string;
  targetType: 'User' | 'Video' | 'Comment' | 'Voice Bio';
  targetName: string;
  reportedBy: string;
  reason: string;
  severity: 'High' | 'Medium' | 'Low';
  status: 'open' | 'warned' | 'suspended' | 'resolved';
  createdAt: string;
  resolutionNote?: string;
}

export interface AdminNotificationLog {
  id: string;
  title: string;
  message: string;
  audience: 'All Users' | 'Selected Users' | 'Creators' | 'Warned Accounts';
  type: 'Announcement' | 'Warning' | 'Feature Update';
  sentAt: string;
  deliveredCount: number;
}

export interface AdminStaffMember {
  id: string;
  name: string;
  email: string;
  role: 'Super Admin' | 'Sub-Admin' | 'Moderator' | 'Support Staff';
  status: 'active' | 'disabled';
  lastLogin: string;
  permissions: string[];
}

export interface AdminAuditLog {
  id: string;
  actor: string;
  role: string;
  action: string;
  target: string;
  timestamp: string;
}

export const INITIAL_USERS: AdminUserRecord[] = [
  {
    id: 'u1',
    fullName: 'Harshitha Rao',
    username: 'harshitha',
    email: 'harshitha@besides.app',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
    status: 'active',
    isVerified: true,
    isReported: false,
    isFakeSuspect: false,
    audience: 18400,
    interests: 328,
    moments: 124,
    replies: 412,
    joinedAt: '2026-06-12',
    lastActive: '2m ago',
    location: 'Hyderabad, IN',
  },
  {
    id: 'u2',
    fullName: 'Maya Ortiz',
    username: 'maya.films',
    email: 'maya@besides.app',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
    status: 'active',
    isVerified: true,
    isReported: false,
    isFakeSuspect: false,
    audience: 42100,
    interests: 190,
    moments: 68,
    replies: 215,
    joinedAt: '2026-07-04',
    lastActive: 'Just now',
    location: 'Madrid, ES',
  },
  {
    id: 'u3',
    fullName: 'Theo Frames',
    username: 'theo.frames',
    email: 'theo@besides.app',
    avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200',
    status: 'active',
    isVerified: true,
    isReported: false,
    isFakeSuspect: false,
    audience: 12900,
    interests: 245,
    moments: 52,
    replies: 180,
    joinedAt: '2026-07-19',
    lastActive: '14m ago',
    location: 'London, UK',
  },
  {
    id: 'u4',
    fullName: 'Crypto Promo Bot',
    username: 'free_airdrop_99',
    email: 'promo99@spammail.io',
    avatarUrl: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=200',
    status: 'suspended',
    isVerified: false,
    isReported: true,
    isFakeSuspect: true,
    audience: 12,
    interests: 1450,
    moments: 3,
    replies: 94,
    joinedAt: '2026-11-28',
    lastActive: '1h ago',
    location: 'Unknown',
    reportReason: 'Mass spam links in video replies & DMs',
  },
  {
    id: 'u5',
    fullName: 'Anusha Sharma',
    username: 'anusha',
    email: 'anusha@besides.app',
    avatarUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200',
    status: 'active',
    isVerified: true,
    isReported: false,
    isFakeSuspect: false,
    audience: 9200,
    interests: 195,
    moments: 86,
    replies: 140,
    joinedAt: '2026-08-03',
    lastActive: '25m ago',
    location: 'Bengaluru, IN',
  },
  {
    id: 'u6',
    fullName: 'Vikram Dev',
    username: 'vikram_x',
    email: 'vikram.dev@besides.app',
    avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200',
    status: 'blocked',
    isVerified: false,
    isReported: true,
    isFakeSuspect: false,
    audience: 540,
    interests: 88,
    moments: 11,
    replies: 37,
    joinedAt: '2026-09-14',
    lastActive: '2d ago',
    location: 'Mumbai, IN',
    reportReason: 'Repeated community guideline violations',
  },
];

export const INITIAL_VIDEOS: AdminVideoRecord[] = [
  {
    id: 'v1',
    title: 'Shooting a full vlog on just a gimbal...',
    creator: 'Maya Ortiz',
    username: 'maya.films',
    thumbnailUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300',
    category: 'Travel',
    hashtags: ['#gimbal', '#filmmaking', '#vlog'],
    duration: '0:42',
    views: 128400,
    likes: 48200,
    comments: 312,
    replies: 15,
    shares: 1300,
    completionRate: 84,
    status: 'published',
    uploadedAt: '2026-12-03 18:20',
  },
  {
    id: 'v2',
    title: 'Tripod gang. Sunset on the salt flats',
    creator: 'Theo Frames',
    username: 'theo.frames',
    thumbnailUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=300',
    category: 'Nature',
    hashtags: ['#sunset', '#saltflats', '#cinematic'],
    duration: '0:29',
    views: 64200,
    likes: 15800,
    comments: 145,
    replies: 12,
    shares: 600,
    completionRate: 78,
    status: 'published',
    uploadedAt: '2026-12-03 14:10',
  },
  {
    id: 'v3',
    title: 'Get free followers fast - click bio link!!',
    creator: 'Crypto Promo Bot',
    username: 'free_airdrop_99',
    thumbnailUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=300',
    category: 'Technology',
    hashtags: ['#promo', '#free'],
    duration: '0:15',
    views: 1420,
    likes: 14,
    comments: 29,
    replies: 0,
    shares: 2,
    completionRate: 19,
    status: 'reported',
    reportReason: 'Phishing / Scam promotion',
    uploadedAt: '2026-12-04 08:45',
  },
  {
    id: 'v4',
    title: 'Midnight street food tour in Old Town',
    creator: 'Anusha Sharma',
    username: 'anusha',
    thumbnailUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=300',
    category: 'Food',
    hashtags: ['#streetfood', '#foodie', '#nightmarket'],
    duration: '0:55',
    views: 92100,
    likes: 24900,
    comments: 408,
    replies: 24,
    shares: 890,
    completionRate: 81,
    status: 'published',
    uploadedAt: '2026-12-02 22:05',
  },
];

export const INITIAL_VOICE_BIOS: AdminVoiceBioRecord[] = [
  {
    id: 'vb1',
    userId: 'u1',
    username: 'harshitha',
    fullName: 'Harshitha Rao',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200',
    durationSec: 7,
    plays: 4820,
    status: 'active',
    updatedAt: '2026-12-01',
  },
  {
    id: 'vb2',
    userId: 'u5',
    username: 'anusha',
    fullName: 'Anusha Sharma',
    avatarUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200',
    durationSec: 12,
    plays: 2150,
    status: 'active',
    updatedAt: '2026-12-02',
  },
  {
    id: 'vb3',
    userId: 'u6',
    username: 'vikram_x',
    fullName: 'Vikram Dev',
    avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200',
    durationSec: 14,
    plays: 310,
    status: 'reported',
    reportReason: 'Abusive language in audio bio',
    updatedAt: '2026-12-03',
  },
];

export const INITIAL_CHAT_REPORTS: AdminChatReport[] = [
  {
    id: 'cr1',
    chatType: 'Direct Message',
    reportedUser: '@free_airdrop_99',
    reportedBy: '@harshitha',
    snippet: '[Reported Message Only] "Claim 5000 tokens now at http://bit.ly/..."',
    reason: 'Scam Link',
    status: 'pending',
    timestamp: '12m ago',
  },
  {
    id: 'cr2',
    chatType: 'Group Chat',
    reportedUser: '@vikram_x',
    reportedBy: '@anusha',
    snippet: '[Reported Message Only] Repeated offensive remarks in Madrid Creators group',
    reason: 'Harassment',
    status: 'pending',
    timestamp: '48m ago',
  },
  {
    id: 'cr3',
    chatType: 'Direct Message',
    reportedUser: '@spam_acct_02',
    reportedBy: '@theo.frames',
    snippet: '[Reported Message Only] Unsolicited commercial promotion',
    reason: 'Spam',
    status: 'resolved',
    timestamp: '3h ago',
  },
];

export const INITIAL_MUSIC: AdminMusicTrack[] = [
  { id: 'm1', title: 'Beside Hits • Trending Beats', artist: 'Beside Original', genre: 'Pop', duration: '0:15', uses: 14200, licensed: true, active: true },
  { id: 'm2', title: 'City Night Lights • Lo-Fi Pop', artist: 'Neo Echo', genre: 'Lo-Fi', duration: '0:30', uses: 8940, licensed: true, active: true },
  { id: 'm3', title: 'Sunset Chill & Bounce', artist: 'DJ Madrid', genre: 'Chill', duration: '0:15', uses: 6310, licensed: true, active: true },
  { id: 'm4', title: 'Electronic Pulse 128 BPM', artist: 'Synth Wave', genre: 'Electronic', duration: '0:60', uses: 4120, licensed: true, active: false },
];

export const INITIAL_FILTERS: AdminFilterItem[] = [
  { id: 'f1', name: 'Beside Glow', category: 'Signature', uses: 28400, active: true },
  { id: 'f2', name: 'Cyber Neon', category: 'Mood', uses: 19200, active: true },
  { id: 'f3', name: 'Golden Hour', category: 'Warm', uses: 15800, active: true },
  { id: 'f4', name: 'Film 90s', category: 'Retro', uses: 9400, active: true },
];

export const INITIAL_COMPLAINTS: AdminComplaint[] = [
  { id: 'cmp-101', targetType: 'Video', targetName: 'Get free followers fast', reportedBy: '@maya.films', reason: 'Phishing / Scam promotion', severity: 'High', status: 'open', createdAt: '2026-12-04 09:12' },
  { id: 'cmp-102', targetType: 'Voice Bio', targetName: '@vikram_x Voice Bio', reportedBy: '@anusha', reason: 'Abusive language in voice bio', severity: 'High', status: 'open', createdAt: '2026-12-04 08:40' },
  { id: 'cmp-103', targetType: 'User', targetName: '@free_airdrop_99', reportedBy: '@harshitha', reason: 'Fake / Bot account sending spam', severity: 'Medium', status: 'warned', createdAt: '2026-12-03 21:15', resolutionNote: 'Account flagged and warning issued' },
  { id: 'cmp-104', targetType: 'Comment', targetName: 'Comment #88412', reportedBy: '@theo.frames', reason: 'Hate speech', severity: 'Low', status: 'resolved', createdAt: '2026-12-03 16:05', resolutionNote: 'Comment removed' },
];

export const INITIAL_NOTIFICATIONS: AdminNotificationLog[] = [
  { id: 'n1', title: 'New 300m Discovery Update', message: 'Explore nearby creators with improved privacy controls!', audience: 'All Users', type: 'Feature Update', sentAt: '2026-12-03 10:00', deliveredCount: 48210 },
  { id: 'n2', title: 'Creator Spotlight Week', message: 'Post a 60s Moment using #BesideSpotlight to get featured.', audience: 'Creators', type: 'Announcement', sentAt: '2026-12-01 18:30', deliveredCount: 8420 },
  { id: 'n3', title: 'Community Guidelines Warning', message: 'Your recent reply violated spam policies.', audience: 'Warned Accounts', type: 'Warning', sentAt: '2026-11-30 14:20', deliveredCount: 14 },
];

export const INITIAL_STAFF: AdminStaffMember[] = [
  { id: 'st1', name: 'Akhil Kumar', email: 'admin@besides.app', role: 'Super Admin', status: 'active', lastLogin: 'Just now', permissions: ['All Modules', 'User Ban', 'Staff Management', 'System Settings'] },
  { id: 'st2', name: 'Riya Verma', email: 'riya.mod@besides.app', role: 'Moderator', status: 'active', lastLogin: '1h ago', permissions: ['Videos & Moments', 'Voice Bios', 'Reports & Complaints', 'Chat Reports'] },
  { id: 'st3', name: 'Karthik Nair', email: 'support@besides.app', role: 'Support Staff', status: 'active', lastLogin: '3h ago', permissions: ['User Lookup', 'Notifications', 'Reports & Complaints'] },
];

export const INITIAL_AUDIT_LOGS: AdminAuditLog[] = [
  { id: 'al1', actor: 'Akhil Kumar', role: 'Super Admin', action: 'Updated For You ranking weights', target: 'Feed & Algorithms', timestamp: '2026-12-04 10:15' },
  { id: 'al2', actor: 'Riya Verma', role: 'Moderator', action: 'Suspended account', target: '@free_airdrop_99', timestamp: '2026-12-04 09:42' },
  { id: 'al3', actor: 'Karthik Nair', role: 'Support Staff', action: 'Resolved complaint', target: 'cmp-104', timestamp: '2026-12-03 16:10' },
];
