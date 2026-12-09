export async function paymentAccountRequest(path: string, fallback: string, method = "GET", data?: object) {
  const response = await fetch(path, {
    method,
    cache: "no-store",
    ...(data === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
  }).catch(() => null);
  if (!response) throw new Error(fallback);
  if (!response.ok) {
    const message = await response.json().catch(() => null);
    throw new Error(typeof message?.error === "string" ? message.error : fallback);
  }
  return response;
}
