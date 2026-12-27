// Makes a password for the app's database login. The database only ever sees a
// scrambled form (SCRAM-SHA-256), because Supabase writes password changes to its logs.
import { spawnSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

export function makePassword() {
  const password = randomBytes(24).toString("base64url");
  const salt = randomBytes(16);
  const rounds = 4096;
  const hmac = (key, text) => createHmac("sha256", key).update(text).digest();
  const salted = pbkdf2Sync(password, salt, rounds, 32, "sha256");
  const stored = createHash("sha256").update(hmac(salted, "Client Key")).digest("base64");
  const server = hmac(salted, "Server Key").toString("base64");
  return {
    password,
    sql: `alter role mooziki_app password 'SCRAM-SHA-256$${rounds}:${salt.toString("base64")}$${stored}:${server}';`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { password, sql } = makePassword();
  const address = `postgres://mooziki_app.jyzbeemwbwccgcysyhhb:${password}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`;
  // The secret goes to the clipboard, never the screen, so it can't end up in a log or chat.
  const copied = spawnSync(process.env.CLIPBOARD_COMMAND ?? "pbcopy", { input: address });
  if (copied.status !== 0) {
    console.error("Couldn't reach the clipboard, so no password was made. This needs a Mac.");
    process.exit(1);
  }
  console.log(`
The new DATABASE_URL is on your clipboard. It's a secret, so it isn't shown here.

1. Paste it into Vercel as DATABASE_URL before copying anything else.
   It's complete, so there's nothing to edit. Save it.

2. Then run this in the Supabase SQL editor (Novaworks project):

${sql}

3. Redeploy in Vercel, so the live site picks up the new address.

Run this again any time to change the password.
`);
}
