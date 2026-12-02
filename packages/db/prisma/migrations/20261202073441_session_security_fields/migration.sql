-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "approxCity" TEXT,
ADD COLUMN     "approxCountry" TEXT,
ADD COLUMN     "ipHash" TEXT,
ADD COLUMN     "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "userAgent" TEXT;

-- CreateIndex
CREATE INDEX "Session_userId_revokedAt_idx" ON "Session"("userId", "revokedAt");
