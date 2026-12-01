import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { ShopSearchForm } from "@/components/ShopSearchForm";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { prisma } from "@/lib/db";
import { getPublishedPosts } from "@/lib/public-content";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.blogTitle, description: t.seo.blogDescription, path: "/blog" });
}

export default async function BlogPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const [t, params] = await Promise.all([getLocale().then(getDict), searchParams]);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const posts = query
    ? await prisma.blogPost.findMany({
        where: {
          published: true,
          OR: [{ title: { contains: query } }, { summary: { contains: query } }, { content: { contains: query } }],
        },
        orderBy: { createdAt: "desc" },
      })
    : await getPublishedPosts();

  return (
    <div className="store-help">
      <header className="store-page-intro">
        <h1 className="page-title">{t.blog.title}</h1>
        <p className="page-desc">{t.storefront.guideLead}</p>
      </header>
      <ShopSearchForm action="/blog" label={t.common.search} placeholder={t.blog.searchPlaceholder} submitLabel={t.storefront.searchAction} query={query} />
      {posts.length > 0 ? (
        <div className="guide-list">
          {posts.map((post) => (
            <article key={post.id} className="card guide-card">
              <time className="muted" dateTime={post.createdAt.toISOString()}>{post.createdAt.toISOString().slice(0, 10)}</time>
              <h2><Link href={"/blog/" + post.slug}>{post.title}</Link></h2>
              <p>{post.summary}</p>
              <Link href={"/blog/" + post.slug} className="text-link">{t.blog.readMore}</Link>
            </article>
          ))}
        </div>
      ) : (
        <div className="guide-list"><EmptyState title={t.blog.empty} href={query ? "/blog" : undefined} action={query ? t.storefront.clearFilters : undefined} /></div>
      )}
    </div>
  );
}
