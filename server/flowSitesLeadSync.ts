import { and, asc, gt, gte } from "drizzle-orm";
import { trialSignups } from "../drizzle/schema";
import { getDb } from "./db";

let active = false;
let lastId = 0;

async function syncNewLeads() {
  const key = process.env.MYDOJO_PORTAL_LEAD_KEY;
  const since = new Date(process.env.MYDOJO_PORTAL_SYNC_FROM ?? "");
  if (!key || !Number.isFinite(since.getTime()) || active) return;
  active = true;
  try {
    const db = await getDb();
    if (!db) return;
    const rows = await db.select({
      id: trialSignups.id, name: trialSignups.name, email: trialSignups.email,
      phone: trialSignups.phone, source: trialSignups.source,
    }).from(trialSignups).where(and(gt(trialSignups.id, lastId), gte(trialSignups.createdAt, since)))
      .orderBy(asc(trialSignups.id)).limit(25);
    for (const row of rows) {
      const phone = row.phone?.trim().slice(0, 40);
      if (!row.name?.trim() || !phone || phone.length < 3) { lastId = row.id; continue; }
      const response = await fetch("https://flow-sites.com/api/trpc/portalWorkspace.submitWebsiteLead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ json: {
          integrationKey: key, eventId: `mydojo-trial:${row.id}`, name: row.name.trim().slice(0, 150),
          phone, email: row.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email) ? row.email.slice(0, 254) : undefined,
          source: row.source || "MyDojo trial signup",
        } }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return; // Retry the same durable record next cycle.
      lastId = row.id;
    }
  } catch {
    console.warn("[FlowSites] Lead sync will retry");
  } finally { active = false; }
}

export function startFlowSitesLeadSync() {
  if (process.env.NODE_ENV !== "production" || !process.env.MYDOJO_PORTAL_LEAD_KEY) return;
  void syncNewLeads();
  setInterval(() => void syncNewLeads(), 60000).unref();
}
