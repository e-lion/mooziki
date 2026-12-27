// Turns payments on: makes the keys, then gives them to NovaPay's server and to Vercel.
// Run it yourself, in your own terminal. Nothing secret is ever shown or written on this computer.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";

// A fixed recent version: an old one already on the computer may not be able to sign in.
const vercel = (args, options = { stdio: "inherit" }) => spawnSync("npx", ["-y", "vercel@69.10.0", ...args], options);

/**
 * Runs on NovaPay's server. Puts Mooziki's key in place of any older one, leaves every other
 * app's alone, and goes back to the old settings if NovaPay doesn't come up again.
 * It travels as input, not as a command, so the key never shows in the server's process list.
 */
export function serverScript(key, folder = "/srv/novapay") {
  if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("That isn't a key this script made.");
  return `set -eu
umask 077
stop() { echo "$1" >&2; exit 1; }
cd ${folder} 2>/dev/null || stop "There's no NovaPay in ${folder} on this server. Nothing was changed."
[ -r .env ] && [ -w .env ] || stop "This login can't change NovaPay's settings. Use one that can, like root. Nothing was changed."
docker info >/dev/null 2>&1 || stop "This login can't restart NovaPay. Use one that can, like root. Nothing was changed."
for name in APP_KEYS REVERSAL_APPS; do
  [ "$(grep -c "^$name=" .env)" = 1 ] || stop "Expected one $name line in NovaPay's settings. Nothing was changed."
  ! grep "^$name=" .env | grep -q '[#$]' || stop "Can't safely edit $name in NovaPay's settings. Nothing was changed."
done

old=.env.before-mooziki
new=$(mktemp)
trap 'rm -f "$new"' EXIT
cp -p .env "$old"
awk '
  function edit(line, add, isKeys,   at, name, value, quote, n, i, parts, kept, item) {
    sub(/[ \\t\\r]+$/, "", line)
    at = index(line, "="); name = substr(line, 1, at); value = substr(line, at + 1)
    quote = substr(value, 1, 1)
    if (quote == "\\"" || quote == "\\047") value = substr(value, 2, length(value) - 2); else quote = ""
    n = split(value, parts, ","); kept = ""
    for (i = 1; i <= n; i++) {
      item = parts[i]; gsub(/^[ \\t]+|[ \\t]+$/, "", item)
      if (item == "" || (isKeys ? item ~ /:mooziki$/ : item == "mooziki")) continue
      kept = kept parts[i] ","
    }
    return name quote kept add quote
  }
  /^APP_KEYS=/ { print edit($0, "${key}:mooziki", 1); next }
  /^REVERSAL_APPS=/ { print edit($0, "mooziki", 0); next }
  { print }
' .env > "$new"
cat "$new" > .env

restart() { docker compose --env-file release.env up -d --wait --wait-timeout 90 >/dev/null 2>&1; }
if ! restart; then
  cat "$old" > .env
  restart || stop "NovaPay didn't restart, even with its old settings back. It needs a look now: docker compose logs, in ${folder}."
  stop "NovaPay didn't restart with the new key, so its old settings are back and it's running."
fi
rm -f "$old"
echo "NovaPay has the new key and is running."
`;
}

async function main() {
  const quit = (message) => {
    console.error(`\n${message}`);
    process.exit(1);
  };
  if (!process.stdin.isTTY) quit("Run this in your own terminal, so it can ask you three questions.");
  if (!existsSync(".vercel/project.json")) quit("First connect this folder to Vercel with: npx vercel link");

  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (question, check, help) => {
    for (;;) {
      const answer = (await prompt.question(`${question}\n> `)).trim();
      if (await check(answer)) return answer;
      console.log(help);
    }
  };
  const contact = await ask(
    "\nWhat phone number or email should guests use if a payment or refund gets stuck?",
    (a) => a.length >= 5 && a.length <= 80,
    "Enter a phone number or an email address.",
  );
  const booths = await ask(
    "\nWhich booth should charge first? Enter its 5-letter code.",
    async (a) => {
      if (!/^[a-z0-9]{5}$/i.test(a)) return false;
      const answer = await fetch(`https://mooziki.novaworks.pro/api/guest/${a.toUpperCase()}`).catch(() => null);
      if (!answer || (!answer.ok && answer.status !== 404)) quit("Couldn't reach Mooziki to check that code. Nothing was changed.");
      return answer.ok;
    },
    "No booth has that code. It's the one under the QR code on the DJ's screen.",
  );
  const login = await ask(
    "\nHow do you log in to NovaPay's server? Enter it like root@1.2.3.4",
    (a) => /^[\w.][\w.-]*@[\w.][\w.-]*$/.test(a),
    "Enter it as name@address.",
  );
  const yes = await ask(
    `
This will:
- add a key for Mooziki on NovaPay's server, then restart NovaPay. Every app that takes
  payments through it pauses for a few seconds, so pick a quiet moment.
- save four settings in Vercel, for the live site only.

Booth ${booths.toUpperCase()} starts charging the next time the site is deployed. Go ahead? (yes/no)`,
    (a) => /^(y|yes|n|no)$/i.test(a),
    "Enter yes or no.",
  );
  prompt.close();
  if (!/^y/i.test(yes)) quit("Nothing was changed.");

  // First, so a sign-in problem shows up before anything changes.
  console.log("\nChecking you're signed in to Vercel...");
  if (vercel(["whoami"]).status !== 0 && vercel(["login"]).status !== 0)
    quit("Couldn't sign in to Vercel. Nothing was changed.");

  const key = randomBytes(32).toString("hex");
  console.log("\nAdding the key to NovaPay...");
  const server = spawnSync("ssh", [login, "sh -s"], { input: serverScript(key), stdio: ["pipe", "inherit", "inherit"] });
  if (server.status !== 0) quit("Stopped there. Vercel wasn't changed.");

  const settings = {
    NOVAPAY_APP_KEY: key,
    CRON_SECRET: randomBytes(32).toString("hex"),
    SUPPORT_CONTACT: contact,
    PAYMENTS_BOOTHS: booths.toUpperCase(),
  };
  for (const [name, value] of Object.entries(settings)) {
    // The other two stay readable in Vercel, so they're easy to change there.
    const secret = /KEY|SECRET/.test(name) ? "--sensitive" : "--no-sensitive";
    const saved = vercel(["env", "add", name, "--environment", "production", secret, "--force", "--yes"], {
      input: value,
      stdio: ["pipe", "inherit", "inherit"],
    });
    if (saved.status !== 0) quit(`Vercel didn't save ${name}. Run this again: it starts over safely with new keys.`);
  }
  console.log(`
All set. Deploy the site again and booth ${booths.toUpperCase()} starts charging.
Until then nothing changes for guests.
`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
