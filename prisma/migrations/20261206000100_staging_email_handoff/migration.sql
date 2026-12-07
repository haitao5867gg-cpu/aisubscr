CREATE TABLE "OrderEmailHandoff" (
    "orderId" TEXT NOT NULL PRIMARY KEY,
    "aiAccountId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "destinationId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'VERIFYING' CHECK ("status" IN ('VERIFYING', 'SWITCHING', 'DELIVERED', 'ATTENTION')),
    "switchStartedAt" DATETIME,
    "deliveredAt" DATETIME,
    "issue" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "OrderEmailHandoff_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OrderEmailHandoff_aiAccountId_fkey" FOREIGN KEY ("aiAccountId") REFERENCES "AiAccount" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OrderEmailHandoff_aiAccountId_key" ON "OrderEmailHandoff"("aiAccountId");
