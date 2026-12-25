/** Why Deepgram refused a token, in words the setup screen can show. */
export function describeTokenError(err: unknown): string {
  const status = err instanceof Error && "statusCode" in err ? err.statusCode : undefined;
  // Deepgram answers a malformed key with 400, not 401
  if (status === 401 || (status === 400 && String(err).includes("Invalid credentials"))) {
    return "Deepgram rejected the API key. Check DEEPGRAM_API_KEY in backend/.env";
  }
  if (status === 403) {
    return "the Deepgram API key lacks permission. Create a key with the Member role and set it as DEEPGRAM_API_KEY in backend/.env";
  }
  return "couldn't get a Deepgram token";
}
