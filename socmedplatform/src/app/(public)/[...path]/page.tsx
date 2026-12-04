import { notFound, permanentRedirect, redirect } from "next/navigation";
import { db } from "@/lib/db";

export const metadata = { robots: { index: false } };

/**
 * Catch-all used only for admin-managed redirects (Admin → Content → Redirects). Every other unmatched URL is a 404.
 * Specific routes always win over this one, so it can never shadow real pages.
 */
export default async function RedirectOr404({ params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const from = "/" + path.map(decodeURIComponent).join("/").toLowerCase().replace(/\/+$/, "");
  if (from.length < 300) {
    const r = await db.redirect.findUnique({ where: { fromPath: from } });
    if (r && r.toPath.startsWith("/") && !r.toPath.startsWith("//")) {
      await db.redirect.update({ where: { id: r.id }, data: { hits: { increment: 1 } } }).catch(() => {});
      if (r.permanent) permanentRedirect(r.toPath);
      redirect(r.toPath);
    }
  }
  notFound();
}
