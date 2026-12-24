const value = process.env.WONBOARD_E2E_PORT ?? "5173";
export const port = Number(value);
if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
  throw new Error("WONBOARD_E2E_PORT must be an integer from 1 to 65535");
}

export const baseURL = new URL(`http://127.0.0.1:${port}`).origin;
