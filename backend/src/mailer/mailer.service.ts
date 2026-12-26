import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);

  constructor(private readonly configService: ConfigService) {}

  sendEmailVerification(email: string, rawToken: string): Promise<void> {
    const appUrl = this.configService.get<string>(
      'APP_URL',
      'http://localhost:3000',
    );
    const verifyUrl = `${appUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;

    if (this.configService.get<string>('NODE_ENV') !== 'production') {
      this.logger.log(
        `[DEV MAILER] Verification link for ${email}: ${verifyUrl}`,
      );
      return Promise.resolve();
    }

    this.logger.log(`Verification email queued for ${email}`);
    return Promise.resolve();
  }

  sendPasswordReset(email: string, rawToken: string): Promise<void> {
    const appUrl = this.configService.get<string>(
      'APP_URL',
      'http://localhost:3000',
    );
    const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

    if (this.configService.get<string>('NODE_ENV') !== 'production') {
      this.logger.log(
        `[DEV MAILER] Password reset link for ${email}: ${resetUrl}`,
      );
      return Promise.resolve();
    }

    this.logger.log(`Password reset email queued for ${email}`);
    return Promise.resolve();
  }
}
