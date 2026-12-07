import { and, eq } from "drizzle-orm";
import { smsConversations, smsMessages } from "../drizzle/schema";
import { getDb } from "./db";
import { getOrCreateConversation, saveMessage } from "./aiSms";
import { normalizePhone, sendSms } from "./sms800";

const SATURDAY_CAMPAIGN_MESSAGE = "DreamCarz: You have been prequalified to rent one of our premium vehicles. Saturday rent-to-own special: no credit check. Call 301-772-2500. Reply STOP.";
const APPOINTMENT_CAMPAIGN_MESSAGE = "DreamCarz: DMV! Vehicles still available. Rent to own - NO CREDIT CHECK. Book today: https://dreamcarz.io/appointments or call 301-772-2500. Visit today: 4500 Forbes Blvd, Lanham, MD. Reply STOP.";
const DMV_AREA_CODES = new Set(["202", "771", "301", "240", "227", "410", "443", "667", "703", "571"]);
let active = false;

type DreamcarzRecipient = { name: string; phone: string };

async function loadDreamcarzRecipients(secret: string) {
  const response = await fetch("https://dreamcarz.io/api/integrations/dreamcarz-sms/recipients", {
    headers: { authorization: `Bearer ${secret}`, accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`DreamCarz recipient relay returned ${response.status}`);
  const payload = await response.json() as { ok?: boolean; recipients?: DreamcarzRecipient[] };
  if (!payload.ok || !Array.isArray(payload.recipients)) throw new Error("DreamCarz recipient relay returned an invalid response");
  return payload.recipients;
}

async function runDreamcarzSaturdayCampaign(mode: "saturday" | "dmv-appointments") {
  const message = mode === "dmv-appointments" ? APPOINTMENT_CAMPAIGN_MESSAGE : SATURDAY_CAMPAIGN_MESSAGE;
  if (active) return;
  const secret = process.env.DREAMCARZ_SMS_RELAY_SECRET?.trim();
  if (!secret) {
    console.error("[DreamCarz SMS] Relay secret is unavailable");
    return;
  }
  active = true;
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  try {
    const allRecipients = await loadDreamcarzRecipients(secret);
    const recipients = mode === "dmv-appointments"
      ? allRecipients.filter(recipient => /^\+1[2-9]\d{9}$/.test(normalizePhone(recipient.phone)) &&
          DMV_AREA_CODES.has(normalizePhone(recipient.phone).slice(2, 5)))
      : allRecipients;
    console.log(`[DreamCarz SMS] Campaign ${mode} started. Targeted: ${recipients.length}, outside target: ${allRecipients.length - recipients.length}`);
    const db = await getDb();
    if (!db) throw new Error("MyDojo SMS database is unavailable");

    for (const recipient of recipients) {
      const phone = normalizePhone(recipient.phone);
      const conversation = await getOrCreateConversation(phone, `DreamCarz — ${recipient.name}`);
      if (conversation.optedOut) {
        skipped += 1;
        continue;
      }
      const duplicate = await db.select({ id: smsMessages.id }).from(smsMessages).where(and(
        eq(smsMessages.conversationId, conversation.id),
        eq(smsMessages.direction, "outbound"),
        eq(smsMessages.senderType, "campaign"),
        eq(smsMessages.body, message),
      )).limit(1);
      if (duplicate.length) {
        skipped += 1;
        continue;
      }
      await db.update(smsConversations).set({ aiEnabled: false } as Partial<typeof smsConversations.$inferInsert>)
        .where(eq(smsConversations.id, conversation.id));
      const result = await sendSms({ to: phone, message });
      await saveMessage(conversation.id, "outbound", "campaign", message, result.messageId, result.success ? "sent" : "failed");
      if (result.success) sent += 1;
      else failed += 1;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    console.log(`[DreamCarz SMS] Campaign completed. Recipients: ${recipients.length}, sent: ${sent}, skipped: ${skipped}, failed: ${failed}`);
  } catch (error) {
    console.error("[DreamCarz SMS] Campaign failed:", error instanceof Error ? error.message : "unknown error");
  } finally {
    active = false;
  }
}

export function startDreamcarzSaturdayCampaign() {
  if (process.env.DREAMCARZ_SMS_CAMPAIGN_ENABLED !== "true") return;
  const mode = process.env.DREAMCARZ_SMS_CAMPAIGN_MODE;
  if (mode && mode !== "saturday" && mode !== "dmv-appointments") {
    console.error("[DreamCarz SMS] Unrecognized campaign mode");
    return;
  }
  const timer = setTimeout(() => void runDreamcarzSaturdayCampaign(mode === "dmv-appointments" ? mode : "saturday"), 8_000);
  timer.unref();
}
