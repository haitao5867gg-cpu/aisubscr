CREATE TABLE "OrderDelivery" (
    "orderId" TEXT NOT NULL PRIMARY KEY,
    "estimatedAt" DATETIME,
    "publishedAt" DATETIME,
    "planName" TEXT,
    "subscriptionEndsAt" DATETIME,
    "instructions" TEXT,
    "confirmedAt" DATETIME,
    "version" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "OrderDelivery_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
