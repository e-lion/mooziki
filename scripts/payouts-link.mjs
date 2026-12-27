// Makes the owner's private payouts link. Only a scrambled copy of its key goes to Vercel.
// Run it yourself, in your own terminal: the link is shown once and saved nowhere.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";

const quit = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};
if (!process.stdout.isTTY) quit("Run this in your own terminal, so only you see the link.");
if (!existsSync(".vercel/project.json")) quit("First connect this folder to Vercel with: npx vercel link");

// A fixed recent version: an old one already on the computer may not be able to sign in.
const vercel = (args, options = { stdio: "inherit" }) => spawnSync("npx", ["-y", "vercel@69.10.0", ...args], options);
if (vercel(["whoami"]).status !== 0 && vercel(["login"]).status !== 0)
  quit("Couldn't sign in to Vercel. Nothing was changed.");

const key = randomBytes(24).toString("base64url");
const saved = vercel(["env", "add", "PAYOUTS_KEY_HASH", "--environment", "production", "--sensitive", "--force", "--yes"], {
  input: createHash("sha256").update(key).digest("hex"),
  stdio: ["pipe", "inherit", "inherit"],
});
if (saved.status !== 0) quit("Vercel didn't save it. Run this again.");

console.log(`
Your private payouts link. Save it now, it won't be shown again:

https://mooziki.novaworks.pro/payouts/${key}

It works after the site is next deployed. Any older payouts link stops working then.
`);
