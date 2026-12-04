"use server";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireActing } from "@/lib/access";
import { str } from "@/lib/forms";

export async function setEnquiryStatus(fd: FormData) {
  const { acting } = await requireActing();
  const status = str(fd, "status") === "CLOSED" ? "CLOSED" : "READ";
  await db.enquiry.updateMany({ where: { id: str(fd, "id"), profileId: acting.id }, data: { status } });
  redirect("/app/enquiries");
}
