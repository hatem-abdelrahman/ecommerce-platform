import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthTokenType, Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { MailerService } from '../mailer/mailer.service';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/token-actions.dto';

export interface SafeUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  isEmailVerified: boolean;
  createdAt: Date;
}

export interface AuthTokensResult {
  accessToken: string;
  refreshToken: string;
  user: SafeUser;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailer: MailerService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthTokensResult> {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
    });

    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash,
        firstName: dto.firstName,
        lastName: dto.lastName,
        role: Role.CUSTOMER,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        isEmailVerified: true,
        createdAt: true,
      },
    });

    const rawVerifyToken = this.generateRandomToken();
    await this.prisma.authToken.create({
      data: {
        tokenHash: this.hashToken(rawVerifyToken),
        type: AuthTokenType.EMAIL_VERIFICATION,
        userId: user.id,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    await this.mailer.sendEmailVerification(user.email, rawVerifyToken);

    return this.issueTokenPair(user);
  }

  async login(dto: LoginDto): Promise<AuthTokensResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!user || !user.isActive || user.deletedAt) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const validPassword = await argon2.verify(user.passwordHash, dto.password);
    if (!validPassword) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const safeUser: SafeUser = {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
    };

    return this.issueTokenPair(safeUser);
  }

  async refresh(rawRefreshToken: string): Promise<AuthTokensResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    let payload: { sub: string; familyId: string };
    try {
      payload = await this.jwtService.verifyAsync<{
        sub: string;
        familyId: string;
      }>(rawRefreshToken, {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const tokenHash = this.hashToken(rawRefreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            isEmailVerified: true,
            isActive: true,
            deletedAt: true,
            createdAt: true,
          },
        },
      },
    });

    if (!stored || !stored.user.isActive || stored.user.deletedAt) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Reuse detection: revoke entire token family if a rotated/revoked token is replayed
    if (stored.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (stored.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    const safeUser: SafeUser = {
      id: stored.user.id,
      email: stored.user.email,
      firstName: stored.user.firstName,
      lastName: stored.user.lastName,
      role: stored.user.role,
      isEmailVerified: stored.user.isEmailVerified,
      createdAt: stored.user.createdAt,
    };

    return this.rotateRefreshToken(
      safeUser,
      stored.id,
      payload.familyId || stored.familyId,
    );
  }

  async logout(rawRefreshToken?: string): Promise<{ message: string }> {
    if (rawRefreshToken) {
      const tokenHash = this.hashToken(rawRefreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return { message: 'Logged out successfully' };
  }

  async verifyEmail(rawToken: string): Promise<{ message: string }> {
    const tokenHash = this.hashToken(rawToken);
    const stored = await this.prisma.authToken.findUnique({
      where: { tokenHash },
    });

    if (
      !stored ||
      stored.type !== AuthTokenType.EMAIL_VERIFICATION ||
      stored.usedAt ||
      stored.expiresAt <= new Date()
    ) {
      throw new BadRequestException('Invalid or expired verification token');
    }

    await this.prisma.$transaction([
      this.prisma.authToken.update({
        where: { id: stored.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: stored.userId },
        data: { isEmailVerified: true },
      }),
    ]);

    return { message: 'Email verified successfully' };
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, isActive: true, deletedAt: true },
    });

    if (user && user.isActive && !user.deletedAt) {
      const rawToken = this.generateRandomToken();
      await this.prisma.$transaction([
        this.prisma.authToken.updateMany({
          where: {
            userId: user.id,
            type: AuthTokenType.PASSWORD_RESET,
            usedAt: null,
          },
          data: { usedAt: new Date() },
        }),
        this.prisma.authToken.create({
          data: {
            tokenHash: this.hashToken(rawToken),
            type: AuthTokenType.PASSWORD_RESET,
            userId: user.id,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          },
        }),
      ]);

      await this.mailer.sendPasswordReset(user.email, rawToken);
    }

    return {
      message: 'If an account exists, a password reset link has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const tokenHash = this.hashToken(dto.token);
    const stored = await this.prisma.authToken.findUnique({
      where: { tokenHash },
    });

    if (
      !stored ||
      stored.type !== AuthTokenType.PASSWORD_RESET ||
      stored.usedAt ||
      stored.expiresAt <= new Date()
    ) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const passwordHash = await argon2.hash(dto.newPassword, {
      type: argon2.argon2id,
    });

    await this.prisma.$transaction([
      this.prisma.authToken.update({
        where: { id: stored.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.user.update({
        where: { id: stored.userId },
        data: { passwordHash },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return { message: 'Password reset successfully' };
  }

  private async issueTokenPair(user: SafeUser): Promise<AuthTokensResult> {
    const familyId = randomUUID();
    const accessToken = await this.signAccessToken(user);
    const { refreshToken, tokenHash, expiresAt } = await this.signRefreshToken(
      user.id,
      familyId,
    );

    await this.prisma.refreshToken.create({
      data: {
        tokenHash,
        familyId,
        userId: user.id,
        expiresAt,
      },
    });

    return { accessToken, refreshToken, user };
  }

  private async rotateRefreshToken(
    user: SafeUser,
    previousTokenId: string,
    familyId: string,
  ): Promise<AuthTokensResult> {
    const accessToken = await this.signAccessToken(user);
    const { refreshToken, tokenHash, expiresAt } = await this.signRefreshToken(
      user.id,
      familyId,
    );

    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: previousTokenId },
        data: {
          revokedAt: new Date(),
          replacedByTokenHash: tokenHash,
        },
      }),
      this.prisma.refreshToken.create({
        data: {
          tokenHash,
          familyId,
          userId: user.id,
          expiresAt,
        },
      }),
    ]);

    return { accessToken, refreshToken, user };
  }

  private async signAccessToken(user: SafeUser): Promise<string> {
    const expiresIn = this.configService.get<string>(
      'JWT_ACCESS_EXPIRES_IN',
      '15m',
    );
    return this.jwtService.signAsync(
      { sub: user.id, email: user.email, role: user.role },
      {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: expiresIn as `${number}${'s' | 'm' | 'h' | 'd'}`,
      },
    );
  }

  private async signRefreshToken(
    userId: string,
    familyId: string,
  ): Promise<{ refreshToken: string; tokenHash: string; expiresAt: Date }> {
    const days = this.configService.get<number>('JWT_REFRESH_EXPIRES_DAYS', 7);
    const refreshToken = await this.jwtService.signAsync(
      { sub: userId, familyId, jti: randomUUID() },
      {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: `${days}d`,
      },
    );

    return {
      refreshToken,
      tokenHash: this.hashToken(refreshToken),
      expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
    };
  }

  private generateRandomToken(): string {
    return randomBytes(32).toString('hex');
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
