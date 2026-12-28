import type * as Actions from "./actions";

/**
 * Calls a server action by name at a fixed address. Next's own server actions get new
 * ids with every build, so a page left open through an update would stop working.
 */
function remote<K extends keyof typeof Actions>(name: K): (typeof Actions)[K] {
  const call = async (...args: unknown[]) => {
    const response = await fetch("/api/act", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, args }),
    });
    if (!response.ok) throw new Error(`${name} answered ${response.status}`);
    return response.json();
  };
  return call as (typeof Actions)[K];
}

export const openBooth = remote("openBooth");
export const findBooth = remote("findBooth");
export const requestSong = remote("requestSong");
export const getCoins = remote("getCoins");
export const moveSong = remote("moveSong");
export const undoMove = remote("undoMove");
export const setBoothOpen = remote("setBoothOpen");
export const withdraw = remote("withdraw");
export const markSent = remote("markSent");
export const turnDown = remote("turnDown");
export const changeNumber = remote("changeNumber");
