import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Placeholder mailer — logs instead of sending until a real transactional
 * email provider (Resend/SendGrid) is wired up in the Notifications module.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  private get frontendUrl() {
    return this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:5173';
  }

  async sendVerificationEmail(email: string, token: string) {
    const link = `${this.frontendUrl}/verify-email?token=${token}`;
    this.logger.log(`Verification email for ${email}: ${link}`);
  }

  async sendPasswordResetEmail(email: string, token: string) {
    const link = `${this.frontendUrl}/reset-password?token=${token}`;
    this.logger.log(`Password reset email for ${email}: ${link}`);
  }

  async sendTeamInviteEmail(email: string, teamName: string, token: string) {
    const link = `${this.frontendUrl}/invites/accept?token=${token}`;
    this.logger.log(`Invite to join "${teamName}" for ${email}: ${link}`);
  }
}
