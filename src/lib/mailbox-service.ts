export const targets = {
  CLAUDE: ["claude", "claude ai", "claude.ai", "anthropic", "anthropic claude", "claude pro", "claude max"],
  GPT: ["gpt", "chatgpt", "chat gpt", "chatgpt plus", "openai", "openai chatgpt", "gpt plus", "chatgpt pro"],
};
export function serviceFor(platform: string) {
  const key = platform.normalize("NFKC").trim().toLowerCase();
  return targets.CLAUDE.includes(key) ? "CLAUDE" : targets.GPT.includes(key) ? "GPT" : null;
}
export const healthLabels = {
  PENDING: "待验证",
  ACTIVE: "正常",
  VERIFY: "需要验证",
  LOCKED: "已锁定",
  DISABLED: "停用",
};
export function provider(email: string) {
  const domain = email.split("@")[1];
  return (
    (
      {
        "outlook.com": "Outlook",
        "hotmail.com": "Hotmail",
        "gmail.com": "Gmail",
        "icloud.com": "iCloud",
      } as Record<string, string>
    )[domain] || domain
  );
}
