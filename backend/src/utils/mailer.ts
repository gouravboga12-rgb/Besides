import nodemailer from 'nodemailer';

export const isSmtpConfigured = (): boolean => {
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  if (!user || !pass) return false;
  if (user === 'your_email@gmail.com' || pass === 'your_gmail_app_password') return false;
  return true;
};

export interface SendOtpResult {
  sentViaEmail: boolean;
  devOtp?: string;
}

/**
 * Sends a 6-digit OTP email when SMTP is configured, or falls back to a server log + dev preview code.
 */
export const sendOtpEmail = async (
  toEmail: string,
  code: string,
  purpose: 'signup' | 'reset_password'
): Promise<SendOtpResult> => {
  const subject =
    purpose === 'signup'
      ? 'Besides — Verify your email address'
      : 'Besides — Password Reset Verification Code';

  const text =
    purpose === 'signup'
      ? `Your Besides verification code is: ${code}\n\nThis code expires in 10 minutes.`
      : `Your Besides password reset code is: ${code}\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.`;

  if (!isSmtpConfigured()) {
    console.log(`📧 [OTP DEV FALLBACK] To: ${toEmail} | Purpose: ${purpose} | Code: ${code}`);
    return { sentViaEmail: false, devOtp: code };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: toEmail,
      subject,
      text,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; background: #0B0814; color: #FFFFFF; border-radius: 14px;">
          <h2 style="margin: 0 0 12px; color: #E0287D;">Besides</h2>
          <p style="margin: 0 0 16px; color: #CBD5E1;">${
            purpose === 'signup'
              ? 'Use this code to verify your email and finish creating your account:'
              : 'Use this code to reset your account password:'
          }</p>
          <div style="font-size: 28px; font-weight: 800; letter-spacing: 6px; padding: 14px 20px; background: #1A1429; border: 1px solid #8A2BE2; border-radius: 10px; text-align: center; color: #00F2FE;">
            ${code}
          </div>
          <p style="margin: 16px 0 0; font-size: 12px; color: #94A3B8;">Expires in 10 minutes.</p>
        </div>
      `,
    });

    return { sentViaEmail: true };
  } catch (err) {
    console.error('SMTP sendMail error, falling back to dev preview:', err);
    return { sentViaEmail: false, devOtp: code };
  }
};
