import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

/**
 * Sends via Resend when RESEND_API_KEY is configured; otherwise logs the
 * content instead, same graceful-degradation pattern used for the other
 * optional third-party integrations in this app (Stripe, Google OAuth).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly resend: Resend | null;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    this.resend = apiKey ? new Resend(apiKey) : null;
  }

  private get frontendUrl() {
    return this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:5173';
  }

  private get fromAddress() {
    return (
      this.config.get<string>('EMAIL_FROM') ??
      'Agent Flow <onboarding@resend.dev>'
    );
  }

  private async send(
    to: string,
    subject: string,
    html: string,
    logFallback: string,
  ) {
    if (!this.resend) {
      this.logger.log(logFallback);
      return;
    }

    try {
      await this.resend.emails.send({
        from: this.fromAddress,
        to,
        subject,
        html,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Failed to send email to ${to}: ${message}`);
    }
  }

  async sendVerificationEmail(email: string, token: string) {
    const link = `${this.frontendUrl}/verify-email?token=${token}`;
    await this.send(
      email,
      'Verify your Agent Flow email',
      `<p>Click to verify your email: <a href="${link}">${link}</a></p>`,
      `Verification email for ${email}: ${link}`,
    );
  }

  async sendPasswordResetEmail(email: string, token: string) {
    const link = `${this.frontendUrl}/reset-password?token=${token}`;
    await this.send(
      email,
      'Reset your Agent Flow password',
      `<p>Click to reset your password: <a href="${link}">${link}</a></p>`,
      `Password reset email for ${email}: ${link}`,
    );
  }

  async sendTeamInviteEmail(email: string, teamName: string, token: string) {
    const link = `${this.frontendUrl}/invites/accept?token=${token}`;
    await this.send(
      email,
      `You've been invited to join "${teamName}" on Agent Flow`,
      `<p>Join "${teamName}" on Agent Flow: <a href="${link}">${link}</a></p>`,
      `Invite to join "${teamName}" for ${email}: ${link}`,
    );
  }

  async sendPaymentFailedEmail(email: string, teamName: string) {
    const link = `${this.frontendUrl}/billing`;
    await this.send(
      email,
      `Payment failed for "${teamName}"`,
      `<p>A payment for "${teamName}" failed. Please <a href="${link}">update your billing details</a> to avoid losing access.</p>`,
      `Payment failed email for ${email} (team "${teamName}")`,
    );
  }

  async sendRepeatedFailureEmail(
    email: string,
    workflowName: string,
    failureCount: number,
  ) {
    const link = `${this.frontendUrl}/workflows`;
    await this.send(
      email,
      `Workflow "${workflowName}" has failed ${failureCount} times in a row`,
      `<p>Workflow "${workflowName}" has failed its last ${failureCount} runs. <a href="${link}">Check the run history</a> to see what's going wrong.</p>`,
      `Repeated failure email for ${email} (workflow "${workflowName}", ${failureCount} consecutive failures)`,
    );
  }
}
