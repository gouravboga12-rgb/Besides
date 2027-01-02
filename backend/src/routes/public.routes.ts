import { Router, Request, Response } from 'express';
import prisma from '../prisma';
import { createSmtpTransporter, isSmtpConfigured } from '../utils/mailer';
import { getCachedAppConfig } from '../services/configCache';
import { resolveLegalContent } from '../utils/defaultLegalContent';

const router = Router();

const DEFAULT_WEBSITE = {
  hero: {
    badge: 'Besides 2.0',
    title: 'Share Real Moments, Right Around You.',
    subtitle:
      'Discover nearby video moments, reply with video comments, share voice bios, and chat instantly.',
    videoUrl: '/site/assets/hero-video.mp4',
  },
  stores: {
    playStoreUrl: '',
    playStoreComingSoon: true,
    appStoreUrl: '',
    appStoreComingSoon: true,
    directApkUrl:
      'https://expo.dev/artifacts/eas/k0kmrnju-OVxyiBp1jOxgFe0W3DPmy4WVYO33mb9SyI.apk',
    webAppUrl: 'https://besides.co.in',
  },
  about: {
    title: 'Built for Real-World Connections',
    body: 'Besides is a next-generation social video and nearby discovery platform built for authentic moments, video replies, voice bios, and real-time connections.',
    highlights: ['Nearby Discovery', 'Video Replies', 'Voice Bios', 'Real-Time Chat'],
  },
  contact: {
    email: 'besidesapp@gmail.com',
    phone: '',
    location: 'Dubai, UAE & Hyderabad, India',
    supportHours: 'Mon–Sat, 9:00 AM – 7:00 PM IST',
    instagramUrl: '',
    twitterUrl: '',
    youtubeUrl: '',
    linkedinUrl: '',
  },
};

function safeJsonParse(raw?: string | null): Record<string, any> | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

// Simple in-memory rate limiter: max 5 contact submissions per 10 minutes per IP
const contactRateBuckets = new Map<string, number[]>();
const CONTACT_RATE_WINDOW_MS = 10 * 60 * 1000;
const CONTACT_RATE_LIMIT = 5;

function isContactRateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (contactRateBuckets.get(ip) || []).filter((t) => now - t < CONTACT_RATE_WINDOW_MS);
  if (hits.length >= CONTACT_RATE_LIMIT) {
    contactRateBuckets.set(ip, hits);
    return true;
  }
  hits.push(now);
  contactRateBuckets.set(ip, hits);
  if (contactRateBuckets.size > 500) {
    for (const [k, v] of contactRateBuckets.entries()) {
      const fresh = v.filter((t) => now - t < CONTACT_RATE_WINDOW_MS);
      if (fresh.length === 0) contactRateBuckets.delete(k);
      else contactRateBuckets.set(k, fresh);
    }
  }
  return false;
}

// GET /api/public/website — serves live CMS content to the multi-page portfolio website
router.get('/website', async (_req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const sections = await prisma.websiteSection.findMany({ where: { isActive: true } });
    const byKey = new Map<string, any>();
    for (const sec of sections) byKey.set(sec.sectionKey, sec);

    const heroRow = byKey.get('hero');
    const storesRow = byKey.get('stores');
    const aboutRow = byKey.get('about');
    const contactRow = byKey.get('contact');

    const storesJson = safeJsonParse(storesRow?.bodyText);
    const contactJson = safeJsonParse(contactRow?.bodyText);

    const hero = {
      badge:
        (heroRow?.ctaLabel && String(heroRow.ctaLabel).trim()) || DEFAULT_WEBSITE.hero.badge,
      title: (heroRow?.title && String(heroRow.title).trim()) || DEFAULT_WEBSITE.hero.title,
      subtitle:
        (heroRow?.subtitle && String(heroRow.subtitle).trim()) ||
        (heroRow?.bodyText &&
        String(heroRow.bodyText).trim() &&
        String(heroRow.bodyText).trim() !== String(heroRow.title || '').trim()
          ? String(heroRow.bodyText).trim()
          : DEFAULT_WEBSITE.hero.subtitle),
      videoUrl:
        (heroRow?.imageUrl && String(heroRow.imageUrl).trim()) ||
        DEFAULT_WEBSITE.hero.videoUrl,
    };

    const stores = storesJson
      ? {
          playStoreUrl:
            typeof storesJson.playStoreUrl === 'string' ? storesJson.playStoreUrl.trim() : '',
          playStoreComingSoon: Boolean(storesJson.playStoreComingSoon),
          appStoreUrl:
            typeof storesJson.appStoreUrl === 'string' ? storesJson.appStoreUrl.trim() : '',
          appStoreComingSoon: Boolean(storesJson.appStoreComingSoon),
          directApkUrl:
            typeof storesJson.directApkUrl === 'string'
              ? storesJson.directApkUrl.trim()
              : DEFAULT_WEBSITE.stores.directApkUrl,
          webAppUrl:
            typeof storesJson.webAppUrl === 'string' && storesJson.webAppUrl.trim()
              ? storesJson.webAppUrl.trim()
              : DEFAULT_WEBSITE.stores.webAppUrl,
        }
      : {
          playStoreUrl:
            (storesRow?.ctaLabel && String(storesRow.ctaLabel).trim()) ||
            DEFAULT_WEBSITE.stores.playStoreUrl,
          playStoreComingSoon: !storesRow?.ctaLabel || /id000000000/.test(String(storesRow.ctaLabel)),
          appStoreUrl:
            (storesRow?.ctaUrl && String(storesRow.ctaUrl).trim()) ||
            DEFAULT_WEBSITE.stores.appStoreUrl,
          appStoreComingSoon: !storesRow?.ctaUrl || /id000000000/.test(String(storesRow.ctaUrl)),
          directApkUrl: DEFAULT_WEBSITE.stores.directApkUrl,
          webAppUrl: DEFAULT_WEBSITE.stores.webAppUrl,
        };

    const rawHighlights = aboutRow?.ctaLabel ? String(aboutRow.ctaLabel) : '';
    const parsedHighlights = rawHighlights
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const about = {
      title: (aboutRow?.title && String(aboutRow.title).trim()) || DEFAULT_WEBSITE.about.title,
      body: (aboutRow?.bodyText && String(aboutRow.bodyText).trim()) || DEFAULT_WEBSITE.about.body,
      highlights: parsedHighlights.length > 0 ? parsedHighlights : DEFAULT_WEBSITE.about.highlights,
    };

    const contact = contactJson
      ? {
          email:
            (typeof contactJson.email === 'string' && contactJson.email.trim()) ||
            DEFAULT_WEBSITE.contact.email,
          phone: typeof contactJson.phone === 'string' ? contactJson.phone.trim() : '',
          location:
            (typeof contactJson.location === 'string' && contactJson.location.trim()) ||
            DEFAULT_WEBSITE.contact.location,
          supportHours:
            (typeof contactJson.supportHours === 'string' && contactJson.supportHours.trim()) ||
            DEFAULT_WEBSITE.contact.supportHours,
          instagramUrl:
            typeof contactJson.instagramUrl === 'string' ? contactJson.instagramUrl.trim() : '',
          twitterUrl:
            typeof contactJson.twitterUrl === 'string' ? contactJson.twitterUrl.trim() : '',
          youtubeUrl:
            typeof contactJson.youtubeUrl === 'string' ? contactJson.youtubeUrl.trim() : '',
          linkedinUrl:
            typeof contactJson.linkedinUrl === 'string' ? contactJson.linkedinUrl.trim() : '',
        }
      : {
          ...DEFAULT_WEBSITE.contact,
          email:
            (aboutRow?.subtitle && String(aboutRow.subtitle).trim()) ||
            DEFAULT_WEBSITE.contact.email,
        };

    return res.json({
      success: true,
      website: { hero, stores, about, contact },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/public/contact — receives enquiries from the portfolio Contact page
router.post('/contact', async (req: Request, res: Response) => {
  try {
    const ip = getClientIp(req);
    if (isContactRateLimited(ip)) {
      return res.status(429).json({
        success: false,
        message: 'Too many messages sent recently. Please try again in a few minutes.',
      });
    }

    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim();
    const subject = String(req.body?.subject || '').trim();
    const message = String(req.body?.message || '').trim();

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Please enter your name (2–100 characters).',
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.',
      });
    }
    if (subject.length < 2 || subject.length > 160) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a subject (2–160 characters).',
      });
    }
    if (message.length < 5 || message.length > 3000) {
      return res.status(400).json({
        success: false,
        message: 'Please enter your message (5–3000 characters).',
      });
    }

    const saved = await prisma.contactEnquiry.create({
      data: { name, email, subject, message, status: 'open' },
    });

    // Optional non-blocking SMTP notification to the configured contact email
    if (isSmtpConfigured()) {
      void (async () => {
        try {
          const contactRow = await prisma.websiteSection.findUnique({
            where: { sectionKey: 'contact' },
          });
          const contactJson = safeJsonParse(contactRow?.bodyText);
          const recipient =
            (typeof contactJson?.email === 'string' && contactJson.email.trim()) ||
            (process.env.SMTP_USER || '').trim() ||
            DEFAULT_WEBSITE.contact.email;
          const from =
            (process.env.SMTP_FROM || '').trim() ||
            `Besides <${(process.env.SMTP_USER || '').trim()}>`;

          const transporter = createSmtpTransporter();
          await transporter.sendMail({
            from,
            to: recipient,
            replyTo: email,
            subject: `[Besides Website] ${subject}`,
            text: `New enquiry from ${name} (${email})\n\nSubject: ${subject}\n\n${message}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #E2E8F0; border-radius: 12px;">
                <h3 style="margin: 0 0 12px; color: #E0287D;">New Website Contact Enquiry</h3>
                <p style="margin: 4px 0;"><strong>Name:</strong> ${escapeHtml(name)}</p>
                <p style="margin: 4px 0;"><strong>Email:</strong> ${escapeHtml(email)}</p>
                <p style="margin: 4px 0;"><strong>Subject:</strong> ${escapeHtml(subject)}</p>
                <hr style="border: none; border-top: 1px solid #E2E8F0; margin: 14px 0;" />
                <p style="white-space: pre-wrap; color: #0F172A; line-height: 1.6;">${escapeHtml(message)}</p>
                <hr style="border: none; border-top: 1px solid #E2E8F0; margin: 14px 0;" />
                <p style="font-size: 12px; color: #64748B;">Manage this enquiry in Admin Panel &rarr; Website Management.</p>
              </div>
            `,
          });
        } catch (mailErr) {
          console.error('Contact enquiry SMTP notification failed:', mailErr);
        }
      })();
    }

    return res.status(201).json({
      success: true,
      enquiryId: saved.id,
      message: 'Message received! Our team will get back to you soon.',
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/public/legal — serves live Terms & Conditions, Privacy Policy & Community Guidelines
router.get('/legal', async (_req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const cfg = await getCachedAppConfig();
    const resolved = resolveLegalContent(cfg.platform);
    return res.json({
      success: true,
      legal: {
        ...resolved,
        updatedAt: cfg.platform.updatedAt || new Date().toISOString(),
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
