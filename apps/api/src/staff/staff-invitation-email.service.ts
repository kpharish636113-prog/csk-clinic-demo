import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type StaffInvitationEmailResult =
  | { status: 'sent' }
  | { status: 'not_configured'; message: string }
  | { status: 'failed'; message: string };

export interface StaffInvitationEmailSender {
  sendInvitation(email: string, staffName: string, token: string): Promise<StaffInvitationEmailResult>;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!);
}

@Injectable()
export class StaffInvitationEmailService implements StaffInvitationEmailSender {
  constructor(private readonly config: ConfigService) {}

  async sendInvitation(
    email: string,
    staffName: string,
    token: string,
  ): Promise<StaffInvitationEmailResult> {
    const apiKey = this.config.get<string>('RESEND_API_KEY')?.trim();
    const from = this.config.get<string>('EMAIL_FROM')?.trim();
    if (!apiKey || !from) {
      return {
        status: 'not_configured',
        message: 'Invitation email is not configured. Set RESEND_API_KEY and EMAIL_FROM in Vercel.',
      };
    }

    const appUrl = this.config.get<string>('PUBLIC_APP_URL')?.trim()
      || 'https://csk-clinic-demo.vercel.app';
    const invitationUrl = new URL('/register', appUrl);
    invitationUrl.searchParams.set('token', token);
    const safeName = escapeHtml(staffName);
    const safeInvitationUrl = escapeHtml(invitationUrl.href);

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Set up your CSK Clinic staff account',
        text: `Hello ${staffName},\n\nYour clinic administrator invited you to set up your CSK Clinic staff account. Set your password using this one-time link within 7 days:\n\n${invitationUrl.href}\n\nIf you were not expecting this invitation, contact your clinic administrator.`,
        html: `<p>Hello ${safeName},</p><p>Your clinic administrator invited you to set up your CSK Clinic staff account.</p><p><a href="${safeInvitationUrl}">Set your password</a></p><p>This one-time link expires in 7 days. If you were not expecting this invitation, contact your clinic administrator.</p>`,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return {
        status: 'failed',
        message: `Resend could not deliver the invitation (HTTP ${response.status}). Check the API key and verified sender address.`,
      };
    }

    return { status: 'sent' };
  }
}
