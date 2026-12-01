import { connection } from "next/server";

export type RequestTimeContext = {
  referenceDate: string; // ISO date string: YYYY-MM-DD
  nowTimestamp: number;  // Epoch ms
};

/**
 * Accesses request-time current date safely for Server Components.
 * Awaits connection() from next/server to inform Turbopack and React Cache Components
 * that clock evaluation occurs exclusively at request time, excluding it from static prerender.
 */
export async function getRequestReferenceDate(): Promise<string> {
  await connection();
  const now = new Date();
  return now.toISOString().split("T")[0];
}

/**
 * Accesses request-time epoch timestamp safely for Server Components.
 */
export async function getRequestTimestamp(): Promise<number> {
  await connection();
  return Date.now();
}

/**
 * Convenience helper returning both the ISO reference date and millisecond timestamp
 * under a single connection() checkpoint.
 */
export async function getRequestTimeContext(): Promise<RequestTimeContext> {
  await connection();
  const now = new Date();
  return {
    referenceDate: now.toISOString().split("T")[0],
    nowTimestamp: now.getTime(),
  };
}
