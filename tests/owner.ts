import postgres from "postgres";

/**
 * For what the app itself may not do: cleaning up and turning back the clock. Set
 * OWNER_DATABASE_URL to run the tests with the app's own limited login in DATABASE_URL.
 */
export const owner = postgres(process.env.OWNER_DATABASE_URL ?? process.env.DATABASE_URL ?? "", { max: 2 });
