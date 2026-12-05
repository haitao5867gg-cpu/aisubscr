ALTER TABLE "Product" ADD COLUMN "usesAccountStock" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Product" ADD COLUMN "accessDays" INTEGER;
ALTER TABLE "Product" ADD COLUMN "deliveryMinutes" INTEGER;
ALTER TABLE "Product" ADD COLUMN "supportTerms" TEXT;

ALTER TABLE "Order" ADD COLUMN "salesMode" TEXT NOT NULL DEFAULT 'DEMO';
ALTER TABLE "OrderItem" ADD COLUMN "usesAccountStock" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrderItem" ADD COLUMN "accessDays" INTEGER;
ALTER TABLE "OrderItem" ADD COLUMN "deliveryMinutes" INTEGER;
ALTER TABLE "OrderItem" ADD COLUMN "supportTerms" TEXT;

ALTER TABLE "AiAccount" ADD COLUMN "productId" TEXT REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AiAccount" ADD COLUMN "orderItemId" TEXT REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "AiAccount_productId_stockStatus_orderItemId_idx" ON "AiAccount"("productId", "stockStatus", "orderItemId");
CREATE INDEX "AiAccount_orderItemId_idx" ON "AiAccount"("orderItemId");
CREATE INDEX "Order_salesMode_createdAt_idx" ON "Order"("salesMode", "createdAt");
