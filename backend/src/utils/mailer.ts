import nodemailer from 'nodemailer';

export const isSmtpConfigured = (): boolean => {
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  if (!user || !pass) return false;
  if (user === 'your_email@gmail.com' || pass === 'your_gmail_app_password') return false;
  return true;
};

export const createSmtpTransporter = () => {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true';
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
};

export interface SendOtpResult {
  sentViaEmail: boolean;
  devOtp?: string;
  error?: string;
}

/**
 * Sends a 6-digit OTP email when SMTP is configured.
 * Never leaks devOtp when SMTP is configured and delivery fails.
 */
export const sendOtpEmail = async (
  toEmail: string,
  code: string,
  purpose: 'signup' | 'reset_password'
): Promise<SendOtpResult> => {
  const isSignup = purpose === 'signup';
  const subject = isSignup
    ? 'Besides — Verify your email address'
    : 'Besides — Password Reset Verification Code';

  const text = isSignup
    ? `Welcome to Besides!\n\nYour email verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not request this code, you can safely ignore this email.`
    : `Your Besides password reset code is: ${code}\n\nThis code expires in 10 minutes. If you did not request this code, you can safely ignore this email.`;

  if (!isSmtpConfigured()) {
    console.log(`📧 [OTP DEV FALLBACK] To: ${toEmail} | Purpose: ${purpose} | Code: ${code}`);
    return { sentViaEmail: false, devOtp: code };
  }

  try {
    const transporter = createSmtpTransporter();
    const user = (process.env.SMTP_USER || '').trim();
    const from = (process.env.SMTP_FROM || '').trim() || `Besides <${user}>`;

    await transporter.sendMail({
      from,
      to: toEmail,
      subject,
      text,
      html: `
        <div style="font-family: Arial, Helvetica, sans-serif; max-width: 500px; margin: 0 auto; padding: 28px 24px; background: #0B0814; color: #FFFFFF; border-radius: 16px; border: 1px solid #2A2040;">
          <h2 style="margin: 0 0 8px; color: #E0287D; font-size: 24px; letter-spacing: 0.4px;">Besides</h2>
          <p style="margin: 0 0 18px; font-size: 13px; color: #94A3B8; font-weight: 600;">
            ${isSignup ? 'Email Verification' : 'Password Reset Verification'}
          </p>
          <p style="margin: 0 0 18px; font-size: 15px; line-height: 1.5; color: #E2E8F0;">
            ${
              isSignup
                ? 'Welcome to Besides! Use the 6-digit verification code below to verify your email and finish creating your account:'
                : 'We received a request to reset your Besides password. Use the 6-digit verification code below to continue:'
            }
          </p>
          <div style="font-size: 32px; font-weight: 800; letter-spacing: 8px; padding: 16px 20px; background: #1A1429; border: 1px solid #8A2BE2; border-radius: 12px; text-align: center; color: #00F2FE;">
            ${code}
          </div>
          <p style="margin: 18px 0 6px; font-size: 13px; color: #CBD5E1;">
            This code expires in <strong>10 minutes</strong>.
          </p>
          <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #94A3B8;">
            If you did not request this code, you can safely ignore this email.
          </p>
          <hr style="border: none; border-top: 1px solid #241B38; margin: 20px 0 12px;" />
          <p style="margin: 0; font-size: 11px; color: #64748B;">
            &copy; ${new Date().getFullYear()} Besides. Please do not share this code with anyone.
          </p>
        </div>
      `,
    });

    return { sentViaEmail: true };
  } catch (err: any) {
    console.error('SMTP sendMail error:', err);
    return { sentViaEmail: false, error: err?.message || 'SMTP send failed' };
  }
};
