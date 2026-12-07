ALTER TABLE "OrderEmailHandoff" ADD COLUMN "guidanceStatus" TEXT NOT NULL DEFAULT 'PENDING'
  CHECK ("guidanceStatus" IN ('PENDING', 'SENDING', 'ACCEPTED', 'RETRY', 'FAILED', 'UNCERTAIN'));
ALTER TABLE "OrderEmailHandoff" ADD COLUMN "guidanceAttemptedAt" DATETIME;
ALTER TABLE "OrderEmailHandoff" ADD COLUMN "guidanceAcceptedAt" DATETIME;
ALTER TABLE "OrderEmailHandoff" ADD COLUMN "guidanceMessageId" TEXT;
