// A stand-in for the n8n request-notification webhook, for local testing
// without n8n. Verifies the HMAC signature exactly as the n8n workflow does.
//
//   N8N_SHARED_SECRET=... node scripts/fake-n8n.mjs   (listens on :5679)
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const secret = process.env.N8N_SHARED_SECRET;
if (!secret) throw new Error("Set N8N_SHARED_SECRET");
const port = Number(process.env.PORT ?? 5679);
const seen = new Set();

createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const ts = req.headers["x-lendloop-timestamp"];
    const sig = String(req.headers["x-lendloop-signature"] ?? "");
    const expected = "sha256=" + createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
    const fresh = Math.abs(Date.now() - Number(ts)) < 5 * 60 * 1000;
    const valid =
      fresh && sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    if (!valid) {
      console.log("REJECTED: bad or stale signature");
      res.writeHead(401).end();
      return;
    }
    const event = JSON.parse(body);
    const duplicate = seen.has(event.eventKey);
    seen.add(event.eventKey);
    console.log(`${duplicate ? "DUPLICATE" : "NOTIFY"} ${event.event} -> ${event.recipient.firstName} <${event.recipient.email}>: ${event.toolName}`);
    res.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ accepted: true, duplicate }));
  });
}).listen(port, () => console.log(`fake n8n listening on http://127.0.0.1:${port}`));
