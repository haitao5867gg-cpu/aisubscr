import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDict } from "@/i18n";
import { getPublishedPost } from "@/lib/public-content";
import { getLocale } from "@/i18n/server";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  const t = getDict(await getLocale());
  return pageMeta({
    title: post?.title || t.seo.blogTitle,
    description: post?.summary || t.seo.blogDescription,
    path: `/blog/${slug}`,
  });
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const zh = getDict(await getLocale());
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) notFound();
  return (
    <article className="guide-article">
      <p className="store-breadcrumb"><Link href="/blog">{zh.home.ctaBlog}</Link></p>
      <header className="store-page-intro">
        <h1 className="page-title">{post.title}</h1>
        <p className="page-desc">
          {post.authorName} · <time dateTime={post.createdAt.toISOString()}>{post.createdAt.toISOString().slice(0, 10)}</time>
        </p>
      </header>
      <div className="card guide-content">{post.content}</div>
    </article>
  );
}
