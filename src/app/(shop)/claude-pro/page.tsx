import type { Metadata } from "next";
import Link from "next/link";
import { ShopIcon } from "@/components/ShopIcon";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { pageMeta } from "@/lib/seo";
import { telegramSupportUrl } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const { pilot } = getDict(await getLocale());
  return pageMeta({ title: pilot.name, description: pilot.homeLead, path: "/claude-pro" });
}

export default async function ClaudeProPilotPage() {
  const { pilot } = getDict(await getLocale());

  return (
    <div className="store-help stack">
      <header className="store-page-intro pilot-intro">
        <span className="badge badge-mock pilot-status">{pilot.stage}</span>
        <h1 className="page-title">{pilot.name}</h1>
        <p className="page-desc">{pilot.homeLead}</p>
        <div className="row pilot-actions">
          <a href={telegramSupportUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
            <ShopIcon name="chat" />{pilot.consult}
          </a>
          <Link href="/products" className="btn btn-secondary">{pilot.sampleOrders}</Link>
        </div>
      </header>
      <div className="support-grid">
        <section className="card support-card">
          <h2>{pilot.overview}</h2>
          <dl className="pilot-facts">
            <div><dt>{pilot.period}</dt><dd>{pilot.onePeriod}</dd></div>
            <div><dt>{pilot.price}</dt><dd>{pilot.pricePending}</dd></div>
            <div><dt>{pilot.estimate}</dt><dd>{pilot.estimatePending}</dd></div>
          </dl>
        </section>
        <section className="card support-card">
          <h2>{pilot.checkTitle}</h2>
          <ol className="plain-list">
            <li>{pilot.login}</li>
            <li>{pilot.plan}</li>
            <li>{pilot.use}</li>
          </ol>
        </section>
      </div>
    </div>
  );
}
