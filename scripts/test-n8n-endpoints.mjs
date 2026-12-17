// Exercises the Convex HTTP endpoints n8n calls, including the failure cases.
// Run after `npx convex run seed:demo`:
//   N8N_SHARED_SECRET=... CONVEX_SITE_URL=http://127.0.0.1:3211 node scripts/test-n8n-endpoints.mjs
import { createHmac } from "node:crypto";
import assert from "node:assert/strict";

const secret = process.env.N8N_SHARED_SECRET;
const site = process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211";
assert.ok(secret, "Set N8N_SHARED_SECRET");

const sign = (ts, body) => "sha256=" + createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
const headers = (body, ts = String(Date.now()), sig = sign(ts, body)) => ({
  "content-type": "application/json",
  "x-lendloop-timestamp": ts,
  "x-lendloop-signature": sig,
});
const GET_BODY = "GET /n8n/overdue-loans";
const getOverdue = (h) => fetch(`${site}/n8n/overdue-loans`, { headers: h });
const postStatus = (payload, h) => {
  const body = JSON.stringify(payload);
  return fetch(`${site}/n8n/reminder-status`, { method: "POST", headers: h ?? headers(body), body });
};

let r = await getOverdue({});
assert.equal(r.status, 401, "unsigned request must be rejected");
console.log("ok  unsigned GET rejected (401)");

r = await getOverdue(headers(GET_BODY, String(Date.now()), "sha256=" + "0".repeat(64)));
assert.equal(r.status, 401);
console.log("ok  wrong signature rejected (401)");

const old = String(Date.now() - 10 * 60 * 1000);
r = await getOverdue(headers(GET_BODY, old));
assert.equal(r.status, 401);
console.log("ok  replayed/stale timestamp rejected (401)");

r = await getOverdue(headers(GET_BODY));
assert.equal(r.status, 200);
const { loans } = await r.json();
assert.ok(loans.length >= 1, "seed has one overdue loan");
const loan = loans[0];
assert.deepEqual(Object.keys(loan).sort(), ["borrower", "daysOverdue", "dueDate", "loanId", "reminderDate", "toolName"]);
assert.deepEqual(Object.keys(loan.borrower).sort(), ["email", "firstName"]);
console.log(`ok  signed GET returned ${loans.length} overdue loan(s), minimal fields only: ${loan.toolName}, ${loan.daysOverdue} days overdue`);

const writeBack = { loanId: loan.loanId, reminderDate: loan.reminderDate, status: "sent" };
r = await postStatus(writeBack);
assert.equal(r.status, 200);
assert.equal((await r.json()).duplicate, false);
console.log("ok  write-back recorded");

r = await postStatus(writeBack);
assert.equal((await r.json()).duplicate, true);
console.log("ok  retried write-back is idempotent (duplicate: true, no new record)");

r = await postStatus({ ...writeBack, status: "failed", error: "late failure" });
assert.equal((await r.json()).duplicate, true);
console.log("ok  a late failure report cannot downgrade a sent reminder");

const tampered = JSON.stringify(writeBack);
r = await fetch(`${site}/n8n/reminder-status`, {
  method: "POST",
  headers: headers(tampered.replace("sent", "failed"), undefined, sign(String(Date.now()), tampered)),
  body: tampered.replace("sent", "failed"),
});
assert.equal(r.status, 401);
console.log("ok  tampered body rejected (401)");

r = await getOverdue(headers(GET_BODY));
const after = (await r.json()).loans;
assert.ok(!after.some((l) => l.loanId === loan.loanId));
console.log("ok  reminded loan no longer returned today, so a re-run sends no duplicate reminder");

console.log("\nAll endpoint checks passed.");
