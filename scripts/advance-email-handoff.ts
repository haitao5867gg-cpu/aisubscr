import { ensureSqlitePragmas, prisma } from "../src/lib/db";
import { advanceEmailHandoff } from "../src/lib/email-handoff";
import { emailHandoffConfig } from "../src/lib/email-handoff-config";

async function main() {
  const config = emailHandoffConfig();
  if (!config) return;
  await ensureSqlitePragmas();
  const status = await advanceEmailHandoff(config);
  if (status !== "idle") console.info("Staging email handoff", status);
}

main()
  .catch(() => {
    console.error("Staging email handoff sweep failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
