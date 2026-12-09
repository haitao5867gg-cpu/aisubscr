CREATE TABLE "PaymentAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL CHECK ("provider" IN ('APPLE', 'GOOGLE')),
    "email" TEXT NOT NULL,
    "emailKey" TEXT NOT NULL,
    "passwordEnc" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK ("status" IN ('UNKNOWN', 'ACTIVE', 'ISSUE', 'DISABLED')),
    "region" TEXT,
    "registeredAt" TEXT,
    "balance" TEXT,
    "currency" TEXT,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CHECK (("balance" IS NULL) = ("currency" IS NULL))
);

CREATE TABLE "PaymentAccountBinding" (
    "aiAccountId" TEXT NOT NULL PRIMARY KEY,
    "paymentAccountId" TEXT NOT NULL,
    "service" TEXT NOT NULL CHECK ("service" IN ('CLAUDE', 'GPT')),
    CONSTRAINT "PaymentAccountBinding_aiAccountId_fkey" FOREIGN KEY ("aiAccountId") REFERENCES "AiAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PaymentAccountBinding_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "PaymentAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PaymentAccount_provider_emailKey_key" ON "PaymentAccount"("provider", "emailKey");
CREATE UNIQUE INDEX "PaymentAccountBinding_paymentAccountId_service_key" ON "PaymentAccountBinding"("paymentAccountId", "service");
