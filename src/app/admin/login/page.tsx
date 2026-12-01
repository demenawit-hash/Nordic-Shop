import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminLoginForm } from "@/components/admin/login-form";
import { getEnv } from "@/lib/env";
import { getAdminSession } from "@/server/admin/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin login", robots: { index: false } };

export default async function AdminLogin() {
  if (await getAdminSession()) redirect("/admin/orders");
  const env = getEnv();
  return (
    <main className="mx-auto max-w-sm px-4 py-24">
      <h1 className="text-3xl">Admin</h1>
      <AdminLoginForm needsEmail={env.ADMIN_AUTH === "supabase"} devHint={env.APP_ENV !== "production" && !env.ADMIN_PASSWORD && env.ADMIN_AUTH === "password"} />
    </main>
  );
}
