import { Injectable } from '@nestjs/common';
import type { RiskReport } from '@brakebit/shared';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateCheckDto } from './dto/create-check.dto';
import { computeRiskScore } from './domain/risk-score';
import { SolanaTokenProvider } from './providers/solana.provider';
import { Prisma } from '@brakebit/db';
import { randomUUID } from 'crypto';
import { CreditsService } from '../credits/credits.service';
import { GuestQuotaService } from '../credits/guest-quota.service';
import { GuestLimitReachedException } from '../credits/guest-limit.error';
import { logEvent } from '../../common/observability/log';
import { UserFacingCheckError } from './check-errors';
import { CREDIT_COSTS } from '../credits/credits.pricing';
import { ForceRefreshRequiresSignInException } from '../credits/force-refresh-auth.error';

export type CheckCaller = { userId: string | null; ip: string; requestId: string };

const DISCLAIMER =
    `Brakebit provides risk indicators for informational purposes only. This is not investment advice, and a score is not an assurance of safety or performance.`;

export type RecentCheckItem = {
    id: string;
    address: string;
    chain: string;
    score: number;
    level: string;
    summary: string;
    createdAt: string;
    token: {
        name: string | null;
        symbol: string | null;
        imageUrl: string | null;
    } | null;
};

@Injectable()
export class ChecksService {
    private readonly solanaProvider= new SolanaTokenProvider();

    constructor(
        private readonly prisma: PrismaService,
        private readonly credits: CreditsService,
        private readonly guestQuota: GuestQuotaService,
    ) {}

    async createCheck(dto: CreateCheckDto, caller: CheckCaller): Promise<RiskReport> {
        const chain = dto.chain ?? 'solana';
        const startedAt = Date.now();
        const requestId = caller.requestId ?? 'none';
        const fresh = dto.fresh === true;

        if (fresh && !caller.userId) {
            throw new ForceRefreshRequiresSignInException();
        }

        if (!fresh) {
            const cached = await this.findFreshCachedReport(dto.address, chain);
            if (cached) {
                logEvent('check_result', {
                    requestId,
                    outcome: 'cache',
                    durationMs: Date.now() - startedAt,
                });
                return cached;
            }
        }

        const gated = Boolean(process.env.DATABASE_URL);
        const refId = randomUUID();
        const spendReason = fresh ? 'force_refresh' : 'live_check';

        if (gated) {
            if (caller.userId) {
                await this.credits.spend(caller.userId, {
                    amount: CREDIT_COSTS.live_check,
                    refId,
                    reason: spendReason,
                });
            } else if (!(await this.guestQuota.consume(caller.ip))) {
                throw new GuestLimitReachedException();
            }
        }

        let input, sources, signalReasons, token;
        const providerStartedAt = Date.now();
        try {
            ({ input, sources, signalReasons, token } = await this.solanaProvider.fetchScoreInput(dto.address));
        } catch (error) {
            if (gated) await this.refundAllowance(caller, refId);
            logEvent('check_result', {
                requestId,
                outcome: 'failed',
                errorKind: error instanceof UserFacingCheckError ? 'user_facing' : 'system',
                providerMs: Date.now() - providerStartedAt,
                durationMs: Date.now() - startedAt,
                refundattempted: gated,
            });
            throw error;
        }
        const providerMs = Date.now() - providerStartedAt;

        const scored = computeRiskScore(input);
        const signals = scored.signals.map((signal) => {
            const reason = signalReasons[signal.key];
            return signal.status === 'unknown' && reason ? { ...signal, reason } : signal;
        });

        const baseFreshness =
            'Mint authority, freeze authority, top-holder share, mint age (paginated RPC history), and display metadata are read from Solana RPC / DAS when available. Liquidity comes from DexScreener pools; LP lock comes from Rugcheck (USD-weighted) with on-chain checks for mid-range locked shares. Any signal can be Unknown when its source has no data for the mint.';
        // Provider notes can carry raw error text (an RPC URL with an API key), so
        // they are never shown. Unknown reasons come from fixed copy in signalReasons.
        const freshnessNote = baseFreshness;

        const report: RiskReport = {
            address: dto.address,
            chain,
            score: scored.score,
            level: scored.level,
            summary: scored.summary,
            reasons: scored.reasons,
            signals,
            sources,
            checkedAt: new Date().toISOString(),
            freshnessNote,
            disclaimer: DISCLAIMER,
            token: {
                name: token.name,
                symbol: token.symbol,
                imageUrl: token.imageUrl,
            },
        };

        await this.saveCheckHistory(report, caller.userId);

        logEvent('check_result', {
            requestId,
            outcome: 'live',
            fresh,
            providerMs,
            durationMs: Date.now() - startedAt,
            unknownSignals: signals.filter((signal) => signal.status === 'unknown').length,
        })
        return report;
    }

    private async refundAllowance(caller: CheckCaller, refId: string): Promise<void> {
        if (caller.userId) {
            await this.credits.refund(caller.userId, refId);
        } else {
            await this.guestQuota.release(caller.ip);
        }
    }
    
    async listRecent(limit = 20): Promise<RecentCheckItem[]> {
        if (!process.env.DATABASE_URL) return [];

        const take = Math.min(Math.max(limit, 1), 50);

        type RecentRow = {
            id: string;
            address: string;
            chain: string;
            score: number;
            level: string;
            summary: string;
            createdAt: Date;
            raw: unknown;
        };

        try {
            const rows = await this.prisma.$queryRaw<RecentRow[]>(Prisma.sql`
                SELECT * FROM (
                    SELECT DISTINCT ON (address)
                        id,
                        address,
                        chain::text AS chain,
                        score,
                        level,
                        summary,
                        "createdAt",
                        raw
                    FROM "CheckHistory"
                    ORDER BY address, "createdAt" DESC
                ) AS latest
                ORDER BY "createdAt" DESC
                LIMIT ${take}
            `);

            return rows.map((row) => {
                const raw = row.raw as { token?: RecentCheckItem['token'] } | null;
                return {
                    id: row.id,
                    address: row.address,
                    chain: row.chain,
                    score: row.score,
                    level: row.level,
                    summary: row.summary,
                    createdAt: new Date(row.createdAt).toISOString(),
                    token: raw?.token ?? null,
                };
            });
        } catch (error) {
            console.warn(
                '[ChecksService] Failed to list recent checks',
                error instanceof Error ? error.message : error,
            );
            return [];
        }
    }

    async listMyHistory(
        userId: string,
        limit = 20,
    ): Promise<RecentCheckItem[]> {
        if (!process.env.DATABASE_URL) return [];

        const take = Math.min(Math.max(limit, 1), 50);

        try {
            const rows = await this.prisma.checkHistory.findMany({
                where: { userId },
                orderBy: { createdAt: 'desc' },
                take,
                select: {
                    id: true,
                    address: true,
                    chain: true,
                    score: true,
                    level: true,
                    summary: true,
                    createdAt: true,
                    raw: true,
                },
            });

            return rows.map((row) => {
                const raw = row.raw as { token?: RecentCheckItem['token'] } | null;
                return {
                    id: row.id,
                    address: row.address,
                    chain: row.chain,
                    score: row.score,
                    level: row.level,
                    summary: row.summary,
                    createdAt: row.createdAt.toISOString(),
                    token: raw?.token ?? null,
                };
            });
        } catch (error) {
            console.warn(
                '[ChecksService] Failed to list my check history',
                error instanceof Error ? error.message : error,
            );
            return [];
        }
    }

    private async saveCheckHistory(report: RiskReport, userId: string | null ): Promise<void> {
        if (!process.env.DATABASE_URL) return;

        try {
            await this.prisma.checkHistory.create({
                data: {
                    userId,
                    address: report.address,
                    chain: report.chain,
                    score: report.score,
                    level: report.level,
                    summary: report.summary,
                    reasons: report.reasons as unknown as Prisma.InputJsonValue,
                    signals: report.signals as unknown as Prisma.InputJsonValue,
                    sources: report.sources as unknown as Prisma.InputJsonValue,
                    raw: report as object,
                },
            });
        } catch (error) {
            console.warn(
                '[CheckService] Failed to persist check history',
                error instanceof Error ? error.message : error,
            );
        }
    }

    private getCacheTtlMs(): number {
        const raw = Number(process.env.CHECK_CACHE_TTL_MS ?? 300_000);
        if (!Number.isFinite(raw) || raw < 0) return 300_000;
        return raw;
    }

    private async findFreshCachedReport(
        address: string,
        chain: string,
    ): Promise<RiskReport | null> {
        const ttlMs = this.getCacheTtlMs();
        if (!process.env.DATABASE_URL || ttlMs === 0) return null;

        try {
            const row = await this.prisma.checkHistory.findFirst({
                where: { address, chain: chain as 'solana' },
                orderBy: { createdAt: 'desc' },
                select: { createdAt: true, raw: true },
            });

            if (!row?.raw) return null;

            const ageMs = Date.now() - row.createdAt.getTime();
            if (ageMs > ttlMs) return null;

            const report = row.raw as unknown as RiskReport;
            if (!report?.address || typeof report.score !== 'number') return null;

            const ttlMin = Math.max(1, Math.round(ttlMs / 60_000));
            const checkedAt =
                typeof report.checkedAt === 'string'
                ? report.checkedAt
                : row.createdAt.toISOString();

            return {
                ...report,
                checkedAt,
                cached: true,
                freshnessNote:
                    `Cached result from ${new Date(checkedAt).toISOString()}. ` +
                    `Live RPC was skipped: results are reused for ${ttlMin} minute(s) after a successful check. ` +
                    (report.freshnessNote ?? ''),
            };
        } catch (error) {
            console.warn(
                `[ChecksService] Cache lookup failed`,
                error instanceof Error ? error.message : error,
            );
            return null;
        }
    }
}


