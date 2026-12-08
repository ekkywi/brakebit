import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import { createHmac } from 'crypto';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { randomToken, sha256Hex } from './crypto-util';
import {
  buildSignInMessage,
  parseSignInMessage,
} from './solana-sign-in-message';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  private requireDatabase(): void {
    if (!process.env.DATABASE_URL) {
      throw new BadRequestException({
        code: 'DATABASE_REQUIRED',
        message: 'Auth requires DATABASE_URL',
      });
    }
  }

  private authDomain(): string {
    return process.env.AUTH_DOMAIN?.trim() || 'localhost:3000';
  }

  private nonceTtlMs(): number {
    const value = Number(process.env.AUTH_NONCE_TTL_MS ?? 600_000);
    return Number.isFinite(value) && value > 0 ? value : 600_000;
  }

  private sessionTtlMs(): number {
    const value = Number(process.env.SESSION_TTL_MS ?? 86_400_000);
    return Number.isFinite(value) && value > 0 ? value : 86_400_000;
  }

  private sessionIdleTtlMs(): number {
    const value = Number(process.env.SESSION_IDLE_TTL_MS ?? 1_800_000);
    return Number.isFinite(value) && value > 0 ? value : 1_800_000;
  }

  private hashIp(ip: string): string | null {
    const salt = process.env.GUEST_IP_SALT?.trim();
    if (!salt || !ip || ip === 'unknown') return null;
    return createHmac('sha256', salt).update(ip).digest('hex');
  }

  private isLookupableIp(ip: string): boolean {
    const trimmed = ip.trim();
    if (!trimmed || trimmed === 'unknown') return false;
    const v4 = trimmed.startsWith('::ffff:')
      ? trimmed.slice('::ffff:'.length)
      : trimmed;
    if (
      v4 === '127.0.0.1' ||
      v4 === '0.0.0.0' ||
      v4.startsWith('10.') ||
      v4.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(v4)
    ) {
      return false;
    }
    if (trimmed === '::1' || trimmed.startsWith('fc') || trimmed.startsWith('fd')) {
      return false;
    }
    return true;
  }

  private async approxLocation(ip: string): Promise<{
    approxCity: string | null;
    approxCountry: string | null;
  }> {
    let lookupIp = ip.trim();
    if (!this.isLookupableIp(lookupIp)) {
      const devIp = process.env.GEOIP_DEV_IP?.trim();
      if (process.env.NODE_ENV === 'production' || !devIp) {
        return { approxCity: null, approxCountry: null };
      }
      lookupIp = devIp;
    }

    const base =
      process.env.GEOIP_BASE_URL?.trim().replace(/\/$/, '') ||
      'https://ipwho.is';
    const url = `${base}/${encodeURIComponent(lookupIp)}`;

    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2_500),
      });
      if (!res.ok) {
        return { approxCity: null, approxCountry: null };
      }
      const body = (await res.json()) as {
        success?: unknown;
        city?: unknown;
        country_code?: unknown;
        country?: unknown;
        message?: unknown;
      };
      if (body.success === false) {
        return { approxCity: null, approxCountry: null };
      }
      const city =
        typeof body.city === 'string' && body.city.trim()
          ? body.city.trim().slice(0, 80)
          : null;
      const countryRaw =
        typeof body.country_code === 'string' && body.country_code.trim()
          ? body.country_code.trim()
          : typeof body.country === 'string' && body.country.trim()
            ? body.country.trim()
            : null;
      const country = countryRaw ? countryRaw.slice(0, 80) : null;
      return { approxCity: city, approxCountry: country };
    } catch {
      return { approxCity: null, approxCountry: null };
    }
  }

  async createNonce(
    address: string,
  ): Promise<{ message: string; nonce: string }> {
    this.requireDatabase();

    const nonce = randomToken(16);
    const now = Date.now();
    const issuedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + this.nonceTtlMs());

    const message = buildSignInMessage({
      domain: this.authDomain(),
      address,
      nonce,
      issuedAt,
      expiresAt: expiresAt.toISOString(),
    });

    await this.prisma.authNonce.create({
      data: {
        address,
        nonceHash: sha256Hex(nonce),
        expiresAt,
      },
    });

    return { message, nonce };
  }

  async verifySignIn(input: {
    address: string;
    message: string;
    signature: string;
    userAgent?: string | null;
    ip?: string | null;
  }): Promise<{
    user: { id: string; walletAddress: string };
    sessionToken: string;
    sessionMaxAgeMs: number;
  }> {
    this.requireDatabase();

    const fields = parseSignInMessage(input.message);
    if (!fields) {
      throw new UnauthorizedException({
        code: 'INVALID_MESSAGE',
        message: 'Sign-in message format is invalid',
      });
    }

    if (fields.domain !== this.authDomain()) {
      throw new UnauthorizedException({
        code: 'INVALID_DOMAIN',
        message: 'Sign-in domain mismatch',
      });
    }

    if (fields.address !== input.address) {
      throw new UnauthorizedException({
        code: 'ADDRESS_MISMATCH',
        message: 'Address does not match message',
      });
    }

    if (Date.parse(fields.expiresAt) <= Date.now()) {
      throw new UnauthorizedException({
        code: 'MESSAGE_EXPIRED',
        message: 'Sign-in message expired',
      });
    }

    const nonceRow = await this.prisma.authNonce.findFirst({
      where: {
        address: input.address,
        nonceHash: sha256Hex(fields.nonce),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!nonceRow) {
      throw new UnauthorizedException({
        code: 'INVALID_NONCE',
        message: 'Nonce is invalid, used, or expired',
      });
    }

    let signatureOk = false;
    try {
      const publicKey = new PublicKey(input.address);
      signatureOk = nacl.sign.detached.verify(
        new TextEncoder().encode(input.message),
        bs58.decode(input.signature),
        publicKey.toBytes(),
      );
    } catch {
      signatureOk = false;
    }

    if (!signatureOk) {
      throw new UnauthorizedException({
        code: 'INVALID_SIGNATURE',
        message: 'Wallet signature is invalid',
      });
    }

    await this.prisma.authNonce.update({
      where: { id: nonceRow.id },
      data: { usedAt: new Date() },
    });

    const user = await this.prisma.user.upsert({
      where: { walletAddress: input.address },
      create: { walletAddress: input.address },
      update: {},
    });

    if (!user.walletAddress) {
      throw new UnauthorizedException({
        code: 'USER_INVALID',
        message: 'User wallet missing',
      });
    }

    const now = new Date();
    const sessionMaxAgeMs = this.sessionTtlMs();
    const ip = input.ip?.trim() || '';
    const location = await this.approxLocation(ip);

    const sessionToken = randomToken(32);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: sha256Hex(sessionToken),
        expiresAt: new Date(now.getTime() + sessionMaxAgeMs),
        lastSeenAt: now,
        userAgent: input.userAgent?.slice(0, 512) || null,
        ipHash: this.hashIp(ip),
        approxCity: location.approxCity,
        approxCountry: location.approxCountry,
      },
    });

    return {
      user: { id: user.id, walletAddress: user.walletAddress },
      sessionToken,
      sessionMaxAgeMs,
    };
  }

  async logout(sessionToken: string | undefined): Promise<void> {
    this.requireDatabase();
    if (!sessionToken) return;

    await this.prisma.session.updateMany({
      where: {
        tokenHash: sha256Hex(sessionToken),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  async me(
    sessionToken: string | undefined,
  ): Promise<{
    id: string;
    walletAddress: string;
    idleExpiresAt: string;
    sessionExpiresAt: string;
  } | null> {
    this.requireDatabase();
    if (!sessionToken) return null;

    const now = new Date();

    const session = await this.prisma.session.findFirst({
      where: {
        tokenHash: sha256Hex(sessionToken),
        revokedAt: null,
        expiresAt: { gt: now },
      },
      include: { user: true },
    });

    if (!session?.user.walletAddress) return null;

    const idleLimitMs = this.sessionIdleTtlMs();
    if (now.getTime() - session.lastSeenAt.getTime() > idleLimitMs) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: now },
      });
      return null;
    }

    await this.prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: now },
    });

    return {
      id: session.user.id,
      walletAddress: session.user.walletAddress,
      idleExpiresAt: new Date(now.getTime() + idleLimitMs).toISOString(),
      sessionExpiresAt: session.expiresAt.toISOString(),
    };
  }

  async listSessions(sessionToken: string | undefined): Promise<{
    sessions: Array<{
      id: string;
      current: boolean;
      createdAt: string;
      lastSeenAt: string;
      expiresAt: string;
      userAgent: string | null;
      approxCity: string | null;
      approxCountry: string | null;
    }>;
  }> {
    this.requireDatabase();
    const current = await this.requireActiveSession(sessionToken);
    const now = new Date();
    const idleLimitMs = this.sessionIdleTtlMs();
  
    const rows = await this.prisma.session.findMany({
      where: {
        userId: current.userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { lastSeenAt: 'desc' },
    });
  
    const sessions = rows
      .filter(
        (row) => now.getTime() - row.lastSeenAt.getTime() <= idleLimitMs,
      )
      .map((row) => ({
        id: row.id,
        current: row.id === current.id,
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        userAgent: row.userAgent,
        approxCity: row.approxCity,
        approxCountry: row.approxCountry,
      }));
  
    return { sessions };
  }
  
  async revokeSession(
    sessionToken: string | undefined,
    sessionId: string,
  ): Promise<void> {
    this.requireDatabase();
    const current = await this.requireActiveSession(sessionToken);
    if (sessionId === current.id) {
      throw new BadRequestException({
        code: 'CANNOT_REVOKE_CURRENT',
        message: 'Use logout to end this device session',
      });
    }
  
    const result = await this.prisma.session.updateMany({
      where: {
        id: sessionId,
        userId: current.userId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  
    if (result.count === 0) {
      throw new BadRequestException({
        code: 'SESSION_NOT_FOUND',
        message: 'Session not found',
      });
    }
  }
  
  async revokeOtherSessions(sessionToken: string | undefined): Promise<{
    revoked: number;
  }> {
    this.requireDatabase();
    const current = await this.requireActiveSession(sessionToken);
    const result = await this.prisma.session.updateMany({
      where: {
        userId: current.userId,
        revokedAt: null,
        NOT: { id: current.id },
      },
      data: { revokedAt: new Date() },
    });
    return { revoked: result.count };
  }
  
  private async requireActiveSession(sessionToken: string | undefined): Promise<{
    id: string;
    userId: string;
  }> {
    const user = await this.me(sessionToken);
    if (!user || !sessionToken) {
      throw new UnauthorizedException({
        code: 'NOT_AUTHENTICATED',
        message: 'Not signed in',
      });
    }
  
    const session = await this.prisma.session.findFirst({
      where: {
        tokenHash: sha256Hex(sessionToken),
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, userId: true },
    });
  
    if (!session) {
      throw new UnauthorizedException({
        code: 'NOT_AUTHENTICATED',
        message: 'Not signed in',
      });
    }
  
    return session;
  }
}
