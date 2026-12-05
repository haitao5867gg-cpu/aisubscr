CREATE TABLE "AiAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "platform" TEXT NOT NULL,
    "platformKey" TEXT NOT NULL,
    "accountRef" TEXT NOT NULL,
    "accountRefKey" TEXT NOT NULL,
    "stockStatus" TEXT NOT NULL DEFAULT 'IN_STOCK' CHECK ("stockStatus" IN ('IN_STOCK', 'SOLD')),
    "stockChangedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkStatus" TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK ("checkStatus" IN ('UNKNOWN', 'ACTIVE', 'BANNED')),
    "checkedAt" DATETIME,
    "checkSource" TEXT CHECK ("checkSource" IN ('ADMIN', 'TOOL')),
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "AiAccount_platformKey_accountRefKey_key" ON "AiAccount"("platformKey", "accountRefKey");
CREATE INDEX "AiAccount_stockStatus_id_idx" ON "AiAccount"("stockStatus", "id");
CREATE INDEX "AiAccount_platformKey_stockStatus_idx" ON "AiAccount"("platformKey", "stockStatus");
