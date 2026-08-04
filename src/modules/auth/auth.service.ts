import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { generateRawToken, hashToken } from '../../common/utils/token.util';
import { PrismaService } from '../../prisma/prisma.service';
import {
  BCRYPT_SALT_ROUNDS,
  EMAIL_VERIFICATION_TOKEN_TTL_MS,
  JwtPayload,
  PASSWORD_RESET_TOKEN_TTL_MS,
} from './auth.constants';
import { ConfirmPasswordResetDto } from './dto/confirm-password-reset.dto';
import { LoginDto } from './dto/login.dto';
import { SignupDto } from './dto/signup.dto';
import { MailService } from './mail.service';

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

type UserRecord = NonNullable<
  Awaited<ReturnType<PrismaService['user']['findUnique']>>
>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {}

  private toPayload(user: UserRecord): JwtPayload {
    return {
      sub: user.id,
      email: user.email,
      role: user.role,
      teamId: user.teamId,
      emailVerified: user.emailVerified,
    };
  }

  sanitize(user: UserRecord) {
    return {
      id: user.id,
      email: user.email,
      oauthProvider: user.oauthProvider,
      createdAt: user.createdAt,
      teamId: user.teamId,
      role: user.role,
      emailVerified: user.emailVerified,
    };
  }

  private async issueTokens(user: UserRecord): Promise<TokenPair> {
    const payload = this.toPayload(user);

    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(payload, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: (this.config.get<string>('JWT_ACCESS_EXPIRES_IN') ??
          '15m') as JwtSignOptions['expiresIn'],
      }),
      this.jwt.signAsync(payload, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: (this.config.get<string>('JWT_REFRESH_EXPIRES_IN') ??
          '7d') as JwtSignOptions['expiresIn'],
      }),
    ]);

    const refreshTokenHash = await bcrypt.hash(
      refreshToken,
      BCRYPT_SALT_ROUNDS,
    );
    await this.prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash },
    });

    return { accessToken, refreshToken };
  }

  async signup(dto: SignupDto) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new ConflictException('An account with that email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS);
    const rawVerificationToken = generateRawToken();

    const user = await this.prisma.$transaction(async (tx) => {
      const team = await tx.team.create({
        data: {
          name: `${dto.email.split('@')[0]}'s Team`,
          subscription: { create: { plan: 'FREE', status: 'active' } },
        },
      });
      return tx.user.create({
        data: {
          email: dto.email,
          passwordHash,
          teamId: team.id,
          role: 'OWNER',
          emailVerificationTokenHash: hashToken(rawVerificationToken),
          emailVerificationExpiresAt: new Date(
            Date.now() + EMAIL_VERIFICATION_TOKEN_TTL_MS,
          ),
        },
      });
    });

    await this.mail.sendVerificationEmail(user.email, rawVerificationToken);

    const tokens = await this.issueTokens(user);
    return { user: this.sanitize(user), tokens };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!user?.passwordHash) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const matches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!matches) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.issueTokens(user);
    return { user: this.sanitize(user), tokens };
  }

  async validateOAuthLogin(email: string) {
    let user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      user = await this.prisma.$transaction(async (tx) => {
        const team = await tx.team.create({
          data: {
            name: `${email.split('@')[0]}'s Team`,
            subscription: { create: { plan: 'FREE', status: 'active' } },
          },
        });
        return tx.user.create({
          data: {
            email,
            oauthProvider: 'google',
            emailVerified: true,
            teamId: team.id,
            role: 'OWNER',
          },
        });
      });
    } else if (!user.oauthProvider) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: { oauthProvider: 'google', emailVerified: true },
      });
    }

    const tokens = await this.issueTokens(user);
    return { user: this.sanitize(user), tokens };
  }

  async refreshTokens(userId: string, rawRefreshToken: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.refreshTokenHash) {
      throw new UnauthorizedException('Session expired');
    }

    const matches = await bcrypt.compare(
      rawRefreshToken,
      user.refreshTokenHash,
    );
    if (!matches) {
      throw new UnauthorizedException('Session expired');
    }

    const tokens = await this.issueTokens(user);
    return { user: this.sanitize(user), tokens };
  }

  async logout(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { refreshTokenHash: null },
    });
  }

  async verifyEmail(rawToken: string) {
    const user = await this.prisma.user.findUnique({
      where: { emailVerificationTokenHash: hashToken(rawToken) },
    });

    if (
      !user ||
      !user.emailVerificationExpiresAt ||
      user.emailVerificationExpiresAt < new Date()
    ) {
      throw new BadRequestException('Invalid or expired verification token');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
      },
    });
  }

  async resendVerification(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.emailVerified) {
      return; // Don't leak account existence/verification state.
    }

    const rawVerificationToken = generateRawToken();
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerificationTokenHash: hashToken(rawVerificationToken),
        emailVerificationExpiresAt: new Date(
          Date.now() + EMAIL_VERIFICATION_TOKEN_TTL_MS,
        ),
      },
    });

    await this.mail.sendVerificationEmail(user.email, rawVerificationToken);
  }

  async requestPasswordReset(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      return; // Don't leak account existence.
    }

    const rawResetToken = generateRawToken();
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetTokenHash: hashToken(rawResetToken),
        passwordResetExpiresAt: new Date(
          Date.now() + PASSWORD_RESET_TOKEN_TTL_MS,
        ),
      },
    });

    await this.mail.sendPasswordResetEmail(user.email, rawResetToken);
  }

  async confirmPasswordReset(dto: ConfirmPasswordResetDto) {
    const user = await this.prisma.user.findUnique({
      where: { passwordResetTokenHash: hashToken(dto.token) },
    });

    if (
      !user ||
      !user.passwordResetExpiresAt ||
      user.passwordResetExpiresAt < new Date()
    ) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_SALT_ROUNDS);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        refreshTokenHash: null, // force re-login on all sessions
      },
    });
  }
}
