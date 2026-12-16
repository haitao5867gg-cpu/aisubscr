-- CreateTable
CREATE TABLE "Mailbox" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "recovery" TEXT,
    "secret" TEXT,
    "recoverySecret" TEXT,
    "health" TEXT NOT NULL DEFAULT 'PENDING',
    "registering" BOOLEAN NOT NULL DEFAULT false,
    "batch" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "registeredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "ownerId" TEXT,
    "deliveredAt" DATETIME,
    "grant" TEXT,
    "expires" DATETIME,
    "grantActor" TEXT,
    CONSTRAINT "Mailbox_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "AiAccount" ADD COLUMN "mailboxId" TEXT REFERENCES "Mailbox"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AiAccount" ADD COLUMN "mailboxService" TEXT;
CREATE UNIQUE INDEX "AiAccount_mailboxId_mailboxService_key" ON "AiAccount"("mailboxId","mailboxService");

-- CreateIndex
CREATE UNIQUE INDEX "Mailbox_email_key" ON "Mailbox"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Mailbox_ownerId_key" ON "Mailbox"("ownerId");
