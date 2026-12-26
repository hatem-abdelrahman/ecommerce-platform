import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthTokenType, Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { MailerService } from '../mailer/mailer.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    refreshToken: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    authToken: {
      create: jest.Mock;
      findUnique: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let jwtService: { signAsync: jest.Mock; verifyAsync: jest.Mock };
  let mailer: {
    sendEmailVerification: jest.Mock;
    sendPasswordReset: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      refreshToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      authToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    };

    jwtService = {
      signAsync: jest.fn().mockResolvedValue('signed-jwt-token'),
      verifyAsync: jest.fn(),
    };

    const configService = {
      get: jest.fn((key: string, fallback?: unknown) => {
        const values: Record<string, unknown> = {
          JWT_ACCESS_EXPIRES_IN: '15m',
          JWT_REFRESH_EXPIRES_DAYS: 7,
        };
        return values[key] ?? fallback;
      }),
      getOrThrow: jest.fn(
        (key: string) => `${key}-secret-value-at-least-32-chars`,
      ),
    } as unknown as ConfigService;

    mailer = {
      sendEmailVerification: jest.fn().mockResolvedValue(undefined),
      sendPasswordReset: jest.fn().mockResolvedValue(undefined),
    };

    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      configService,
      mailer as unknown as MailerService,
    );
  });

  it('registers a customer with Argon2id hash and sends verification email', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      firstName: 'Alice',
      lastName: 'Smith',
      role: Role.CUSTOMER,
      isEmailVerified: false,
      createdAt: new Date(),
    });
    prisma.authToken.create.mockResolvedValue({});
    prisma.refreshToken.create.mockResolvedValue({});

    const res = await service.register({
      email: 'alice@example.com',
      password: 'Password123!',
      firstName: 'Alice',
      lastName: 'Smith',
    });

    expect(res.accessToken).toBe('signed-jwt-token');
    expect(res.user.role).toBe(Role.CUSTOMER);
    const createCalls = prisma.user.create.mock.calls as Array<
      [{ data: { passwordHash: string; role: Role } }]
    >;
    const createArg = createCalls[0][0];
    expect(createArg.data.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(mailer.sendEmailVerification).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate email registration', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'existing-id' });

    await expect(
      service.register({
        email: 'alice@example.com',
        password: 'Password123!',
        firstName: 'Alice',
        lastName: 'Smith',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects login for inactive user', async () => {
    const hash = await argon2.hash('Password123!', { type: argon2.argon2id });
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      passwordHash: hash,
      isActive: false,
      deletedAt: null,
    });

    await expect(
      service.login({ email: 'alice@example.com', password: 'Password123!' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('revokes entire refresh token family on reuse detection', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      familyId: 'fam-1',
    });
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'rt-1',
      familyId: 'fam-1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 10000),
      user: {
        id: 'user-1',
        email: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Smith',
        role: Role.CUSTOMER,
        isEmailVerified: true,
        isActive: true,
        deletedAt: null,
        createdAt: new Date(),
      },
    });
    prisma.refreshToken.updateMany.mockResolvedValue({ count: 2 });

    await expect(service.refresh('reused-token')).rejects.toThrow(
      UnauthorizedException,
    );
    const updateCalls = prisma.refreshToken.updateMany.mock.calls as Array<
      [
        {
          where: { familyId: string; revokedAt: null };
          data: { revokedAt: Date };
        },
      ]
    >;
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0][0].where).toEqual({
      familyId: 'fam-1',
      revokedAt: null,
    });
    expect(updateCalls[0][0].data.revokedAt).toBeInstanceOf(Date);
  });

  it('rejects expired or already used email verification token', async () => {
    prisma.authToken.findUnique.mockResolvedValue({
      id: 'tok-1',
      type: AuthTokenType.EMAIL_VERIFICATION,
      usedAt: new Date(),
      expiresAt: new Date(Date.now() + 10000),
    });

    await expect(service.verifyEmail('some-token')).rejects.toThrow(
      BadRequestException,
    );
  });
});
