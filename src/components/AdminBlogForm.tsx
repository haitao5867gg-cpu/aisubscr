"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDict } from "@/components/LocaleProvider";
import { Catalog } from "./admin/Catalog";
import { formatShanghai } from "@/lib/admin-stats";

type Post = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  content: string;
  published: boolean;
  updatedAt: Date;
};
export function BlogCatalog({ posts }: { posts: Post[] }) {
  const t = useDict();
  return (
    <Catalog
      icon="blog"
      name={t.admin.publishPost}
      states={[t.admin.published, t.admin.draft]}
      add={(done) => <AdminBlogForm done={done} />}
      entries={posts.map((p) => ({
        id: p.id,
        title: p.title,
        caption: "/blog/" + p.slug,
        meta: formatShanghai(p.updatedAt),
        active: p.published,
        editor: <AdminBlogForm key={p.updatedAt.toISOString()} post={p} />,
      }))}
    />
  );
}

export function AdminBlogForm({ post, done }: { post?: Post; done?: () => void }) {
  const zh = useDict();
  const router = useRouter();
  const [slug, setSlug] = useState(post?.slug ?? "");
  const [title, setTitle] = useState(post?.title ?? "");
  const [summary, setSummary] = useState(post?.summary ?? "");
  const [content, setContent] = useState(post?.content ?? "");
  const [published, publish] = useState(post?.published ?? !done);
  const prefix = "post-" + (post ? post.id + "-" : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="card stack"
      style={{ padding: "1.25rem" }}
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        if (!slug.trim() || !title.trim() || !summary.trim() || !content.trim()) {
          setError(zh.common.fieldRequired);
          return;
        }
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug.trim())) {
          setError(zh.admin.slugInvalid);
          return;
        }
        setBusy(true);
        try {
          const res = await fetch(post ? "/api/admin/blog/" + post.id : "/api/admin/blog", {
            method: post ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              slug: slug.trim(),
              title: title.trim(),
              summary: summary.trim(),
              content: content.trim(),
              published,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            setError(typeof data.error === "string" && data.error ? data.error : zh.admin.actionFailed);
            return;
          }
          if (!post) {
            setSlug("");
            setTitle("");
            setSummary("");
            setContent("");
          }
          router.refresh();
          done?.();
        } catch {
          setError(zh.common.requestFailed);
        } finally {
          setBusy(false);
        }
      }}
    >
      {!post && !done && <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{zh.admin.publishPost}</h2>}
      <div>
        <label className="label" htmlFor={prefix + "slug"}>
          {zh.admin.slug}
        </label>
        <input
          id={prefix + "slug"}
          className="input"
          required
          value={slug}
          onChange={(e) => setSlug(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor={prefix + "title"}>
          {zh.admin.postTitle}
        </label>
        <input
          id={prefix + "title"}
          className="input"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor={prefix + "summary"}>
          {zh.admin.summary}
        </label>
        <input
          id={prefix + "summary"}
          className="input"
          required
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor={prefix + "body"}>
          {zh.admin.body}
        </label>
        <textarea
          id={prefix + "body"}
          className="textarea"
          required
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      </div>
      {(done || post) && (
        <label className="row">
          <input type="checkbox" checked={published} onChange={(e) => publish(e.target.checked)} />
          {zh.admin.publishPost}
        </label>
      )}
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      <button className="btn btn-primary" type="submit" disabled={busy}>
        {busy ? zh.common.loading : post || done ? zh.admin.save : zh.admin.publishPost}
      </button>
    </form>
  );
}
