import * as actions from "@/lib/actions";

const ACTIONS = new Map<string, (...args: never[]) => Promise<unknown>>(Object.entries(actions));

/** Pages open during an update still call this, so keep names and arguments compatible. */
export async function POST(request: Request) {
  // Browsers ask permission before another site can send JSON, and it's never given.
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return Response.json({ error: "Send JSON" }, { status: 415 });

  const body = (await request.json().catch(() => null)) as { name?: unknown; args?: unknown } | null;
  const action = ACTIONS.get(String(body?.name));
  if (!action || !Array.isArray(body?.args)) return Response.json({ error: "No such action" }, { status: 400 });

  return Response.json(await action(...(body.args as never[])), { headers: { "Cache-Control": "private, no-store" } });
}
