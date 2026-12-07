import { ensureSqlitePragmas, prisma } from "../src/lib/db";
import { cloudflareEmailRouting } from "../src/lib/cloudflare-email-routing";
import { advanceEmailHandoff } from "../src/lib/email-handoff";
import { emailHandoffConfig } from "../src/lib/email-handoff-config";
import { advanceEmailHandoffGuidance } from "../src/lib/email-handoff-guidance";

async function main() {
  const config = emailHandoffConfig();
  if (!config) return;
  await ensureSqlitePragmas();
  const routing = cloudflareEmailRouting(config);
  const status = await advanceEmailHandoff(config, routing);
  if (status !== "idle") console.info("Staging email handoff", status);
  const guidance = await advanceEmailHandoffGuidance(config, routing);
  if (guidance !== "idle") console.info("Staging Claude delivery email", guidance);
}

main()
  .catch(() => {
    console.error("Staging email handoff sweep failed");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
