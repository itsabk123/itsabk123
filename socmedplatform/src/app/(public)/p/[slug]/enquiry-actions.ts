"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { clientIp } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { str } from "@/lib/forms";
import { notifyProfile } from "@/lib/notify";
import { spamScore } from "@/lib/fraud";

/** Public, consented contact form. Visitor details are shown only to the profile's team and never published. */
export async function sendEnquiry(fd: FormData) {
  const slug = str(fd, "slug", 100);
  const back = `/p/${slug}`;
  if (str(fd, "website")) redirect(`${back}?ok=Thanks`); // honeypot
  const ip = await clientIp();
  if (!(await rateLimit(`enquiry:${ip}`, 5, 3600))) redirect(`${back}?err=Too+many+messages.+Please+try+later.#enquiry`);
  const p = await db.profile.findUnique({ where: { slug } });
  if (!p || p.status !== "PUBLISHED" || p.visibility === "PRIVATE") redirect("/");
  const name = str(fd, "name", 120), email = str(fd, "email", 200), message = str(fd, "message", 3000), company = str(fd, "company", 120);
  if (!name || !/^\S+@\S+\.\S+$/.test(email) || message.length < 10) redirect(`${back}?err=Please+fill+in+your+name,+a+valid+email+and+a+message.#enquiry`);
  if (str(fd, "consent") !== "on") redirect(`${back}?err=Please+agree+to+share+your+details+with+this+profile.#enquiry`);
  if (spamScore(message, 0) >= 0.7) redirect(`${back}?err=Your+message+looks+like+spam.+Remove+extra+links+and+try+again.#enquiry`);
  await db.enquiry.create({ data: { profileId: p.id, name, email, company: company || null, message, consent: true } });
  await notifyProfile(p.id, "deals", { title: `New enquiry from ${name}`, body: message.slice(0, 140), link: "/app/enquiries" });
  redirect(`${back}?ok=Thanks+%E2%80%94+your+message+was+sent.#enquiry`);
}
