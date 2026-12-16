-- CreateTable
CREATE TABLE "PaymentEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "accountId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "delta" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "balance" TEXT NOT NULL,
    "aiRef" TEXT,
    "note" TEXT,
    "actorId" TEXT,
    "actorEmail" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "PaymentAccount" ADD COLUMN "recoveryEnc" TEXT;
ALTER TABLE "PaymentAccount" ADD COLUMN "phoneEnc" TEXT;
ALTER TABLE "PaymentAccount" ADD COLUMN "twoFactor" TEXT NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE "PaymentAccount" ADD COLUMN "cost" TEXT;
ALTER TABLE "PaymentAccount" ADD COLUMN "costCurrency" TEXT;
ALTER TABLE "PaymentAccount" ADD COLUMN "source" TEXT;
ALTER TABLE "PaymentAccount" ADD COLUMN "purchasedAt" TEXT;
-- CreateIndex
CREATE INDEX "PaymentEntry_accountId_id_idx" ON "PaymentEntry"("accountId", "id");

-- Preserve the exact recorded decimal, including known zero balances.
INSERT INTO "PaymentEntry" ("accountId","kind","delta","currency","balance","actorEmail")
SELECT id,'OPENING',balance,currency,balance,'migration' FROM "PaymentAccount" WHERE balance IS NOT NULL;
