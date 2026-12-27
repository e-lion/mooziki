import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { serverScript } from "../scripts/payments-setup.mjs";

const key = "ab".repeat(32);

/** Runs the server's part on a pretend server. `docker` is a stand-in that fails when told to. */
function run(env: string, restarts = "true") {
  const folder = mkdtempSync(join(tmpdir(), "novapay-"));
  writeFileSync(join(folder, ".env"), env);
  writeFileSync(join(folder, "docker"), `#!/bin/sh\n[ "$1" = info ] && exit 0\necho "$*" >> "${folder}/calls"\n${restarts}\n`);
  chmodSync(join(folder, "docker"), 0o755);
  const { status, stdout, stderr } = spawnSync("sh", ["-s"], {
    input: serverScript(key, folder),
    env: { ...process.env, PATH: `${folder}:${process.env.PATH}` },
    encoding: "utf8",
  });
  const result = {
    status,
    said: stdout + stderr,
    env: readFileSync(join(folder, ".env"), "utf8"),
    restarted: existsSync(join(folder, "calls")),
    leftovers: existsSync(join(folder, ".env.before-mooziki")),
  };
  rmSync(folder, { recursive: true });
  return result;
}

test("the key is added without touching other apps or settings", () => {
  const r = run("PORT=4001\nAPP_KEYS=k1:macao,k2:novaworks\nMPESA_PASSKEY=a=b&c\\d\nREVERSAL_APPS=novaworks\n");
  assert.equal(r.status, 0, r.said);
  assert.equal(r.env, `PORT=4001\nAPP_KEYS=k1:macao,k2:novaworks,${key}:mooziki\nMPESA_PASSKEY=a=b&c\\d\nREVERSAL_APPS=novaworks,mooziki\n`);
  assert.deepEqual([r.restarted, r.leftovers, r.said.includes(key)], [true, false, false]);
});

test("running it again replaces the old key, whatever the quoting", () => {
  assert.match(run('APP_KEYS="k1:macao,old:mooziki"\nREVERSAL_APPS=\'mooziki\'\n').env, new RegExp(`^APP_KEYS="k1:macao,${key}:mooziki"\nREVERSAL_APPS='mooziki'\n$`));
  assert.equal(run("APP_KEYS=\nREVERSAL_APPS=\n").env, `APP_KEYS=${key}:mooziki\nREVERSAL_APPS=mooziki\n`);
});

test("settings it doesn't understand are left alone", () => {
  for (const env of ["APP_KEYS=k:macao\n", "APP_KEYS=a:b\nAPP_KEYS=c:d\nREVERSAL_APPS=b\n", "APP_KEYS=a:b # note\nREVERSAL_APPS=b\n"]) {
    const r = run(env);
    assert.deepEqual([r.status, r.env, r.restarted], [1, env, false]);
    assert.match(r.said, /Nothing was changed/);
  }
});

test("if NovaPay doesn't come back, its old settings do", () => {
  const env = "APP_KEYS=k:macao\nREVERSAL_APPS=macao\n";
  const r = run(env, `! grep -q mooziki .env`);
  assert.deepEqual([r.status, r.env], [1, env]);
  assert.match(r.said, /old settings are back/);
});
