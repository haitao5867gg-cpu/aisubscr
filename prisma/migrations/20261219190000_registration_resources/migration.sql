BEGIN IMMEDIATE;
-- CreateTable
CREATE TABLE "ProxyExit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "address" TEXT NOT NULL,
    "provider" TEXT,
    "region" TEXT,
    "protocol" TEXT,
    "host" TEXT,
    "port" INTEGER,
    "expiresOn" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PhoneLine" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "numberEnc" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "lastFour" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "expiresOn" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "RecoveryInbox" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "inboxKey" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 5,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "verifiedAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "FundingCard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "issuer" TEXT,
    "network" TEXT NOT NULL,
    "lastFour" TEXT NOT NULL,
    "expiresOn" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AppleGiftCard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "stockNo" TEXT NOT NULL,
    "codeEnc" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "lastFour" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "amount" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "purchasedOn" TEXT NOT NULL,
    "cost" TEXT,
    "costCurrency" TEXT,
    "fundingCardId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "redeemedAt" DATETIME,
    "accountId" TEXT,
    "entryId" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AppleGiftCard_fundingCardId_fkey" FOREIGN KEY ("fundingCardId") REFERENCES "FundingCard" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AppleGiftCard_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "AppleGiftCard_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "PaymentEntry" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ProxyExit_address_key" ON "ProxyExit"("address");

-- CreateIndex
CREATE UNIQUE INDEX "PhoneLine_fingerprint_key" ON "PhoneLine"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "RecoveryInbox_inboxKey_key" ON "RecoveryInbox"("inboxKey");

-- CreateIndex
CREATE UNIQUE INDEX "FundingCard_label_key" ON "FundingCard"("label");

-- CreateIndex
CREATE UNIQUE INDEX "AppleGiftCard_stockNo_key" ON "AppleGiftCard"("stockNo");

-- CreateIndex
CREATE UNIQUE INDEX "AppleGiftCard_fingerprint_key" ON "AppleGiftCard"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "AppleGiftCard_entryId_key" ON "AppleGiftCard"("entryId");

-- CreateIndex
CREATE INDEX "AppleGiftCard_fundingCardId_idx" ON "AppleGiftCard"("fundingCardId");

-- CreateIndex
CREATE INDEX "AppleGiftCard_accountId_idx" ON "AppleGiftCard"("accountId");

-- CreateIndex
CREATE INDEX "AppleGiftCard_status_purchasedOn_idx" ON "AppleGiftCard"("status", "purchasedOn");

-- Nullable references preserve existing records. Do not rebuild the three inventory tables.
ALTER TABLE "AiAccount" ADD COLUMN "registrationIpId" TEXT REFERENCES "ProxyExit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentAccount" ADD COLUMN "registrationIpId" TEXT REFERENCES "ProxyExit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentAccount" ADD COLUMN "phoneLineId" TEXT REFERENCES "PhoneLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Mailbox" ADD COLUMN "registrationIpId" TEXT REFERENCES "ProxyExit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Mailbox" ADD COLUMN "recoveryId" TEXT REFERENCES "RecoveryInbox"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "AiAccount_registrationIpId_idx" ON "AiAccount"("registrationIpId");
CREATE INDEX "PaymentAccount_registrationIpId_idx" ON "PaymentAccount"("registrationIpId");
CREATE INDEX "PaymentAccount_phoneLineId_idx" ON "PaymentAccount"("phoneLineId");
CREATE INDEX "Mailbox_registrationIpId_idx" ON "Mailbox"("registrationIpId");
CREATE INDEX "Mailbox_recoveryId_idx" ON "Mailbox"("recoveryId");

-- Preserve the literal address used on each mailbox. Count Gmail aliases together
-- and leave previously used inboxes unverified until an operator checks them.
CREATE TEMP TABLE "recoveryLinks" AS
WITH addresses AS (
  SELECT id, lower(trim(recovery)) AS email FROM "Mailbox"
  WHERE recovery IS NOT NULL AND trim(recovery) <> ''
), parts AS (
  SELECT *, substr(email, 1, instr(email, '@') - 1) AS localPart,
    substr(email, instr(email, '@') + 1) AS domain FROM addresses
)
SELECT id, email, CASE WHEN domain IN ('gmail.com', 'googlemail.com')
    THEN replace(substr(localPart, 1, instr(localPart || '+', '+') - 1), '.', '') || '@gmail.com'
    ELSE email END AS inboxKey
FROM parts;

INSERT INTO "RecoveryInbox" ("id", "email", "inboxKey", "updatedAt")
SELECT lower(hex(randomblob(16))), min(email), inboxKey, CURRENT_TIMESTAMP
FROM "recoveryLinks" GROUP BY inboxKey;

CREATE UNIQUE INDEX recoveryLinks_id ON recoveryLinks(id);
UPDATE "Mailbox" SET "recoveryId" = (
    SELECT i.id FROM recoveryLinks r JOIN RecoveryInbox i ON i.inboxKey = r.inboxKey
    WHERE r.id = "Mailbox".id
) WHERE id IN (SELECT id FROM recoveryLinks);
DROP TABLE "recoveryLinks";
COMMIT;
