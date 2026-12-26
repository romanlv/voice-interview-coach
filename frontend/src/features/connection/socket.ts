import type { CallHandlers } from "./connection.ts";

// Deepgram closes a socket that gets neither audio nor a KeepAlive for ~10s
const KEEPALIVE_INTERVAL_MS = 8_000;

interface SocketOptions<Message> {
  url: string;
  protocols?: string[];
  signal: AbortSignal;
  timeoutMs: number;
  handlers: CallHandlers;
  onOpen?: (send: (message: object) => boolean) => void;
  /** Gets everything but audio */
  onMessage: (message: Message) => void;
}

export interface CallSocket {
  /** Settles when the socket opens, or fails to */
  opened: Promise<void>;
  /** False when the socket isn't open */
  send: (message: object) => boolean;
  sendAudio: (chunk: ArrayBuffer) => void;
  /** Closes it for good; nothing is reported after that */
  close: () => void;
}

/** What both kinds of call have in common: opening, staying alive, and noticing a lost connection. */
export function openSocket<Message>(options: SocketOptions<Message>): CallSocket {
  const { url, protocols, signal, timeoutMs, handlers } = options;
  const ws = new WebSocket(url, protocols);
  ws.binaryType = "arraybuffer";
  // Frames still queued on a socket we've closed must not touch the next call
  let closed = false;
  let keepAlive: ReturnType<typeof setInterval> | undefined;

  const send = (message: object) => {
    if (ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(message));
    return true;
  };
  const stop = () => {
    closed = true;
    clearInterval(keepAlive);
    signal.removeEventListener("abort", close);
  };
  function close() {
    stop();
    if (ws.readyState !== WebSocket.CLOSED) ws.close(1000, "User disconnected");
  }
  signal.addEventListener("abort", close);

  const opened = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Timed out connecting to the voice service.")),
      timeoutMs,
    );
    ws.addEventListener("open", () => {
      clearTimeout(timeout);
      if (closed) return;
      options.onOpen?.(send);
      // Don't wait a full interval: mic audio only starts flowing after this resolves
      send({ type: "KeepAlive" });
      keepAlive = setInterval(() => send({ type: "KeepAlive" }), KEEPALIVE_INTERVAL_MS);
      resolve();
    });
    ws.addEventListener("error", (e) => {
      console.error("WebSocket error:", e);
      clearTimeout(timeout);
      reject(new Error("Couldn't connect to the voice service."));
    });
    ws.addEventListener("close", (e) => {
      clearTimeout(timeout);
      // No-op once resolved; covers a close before open
      reject(new Error(`The voice service closed the connection (${e.code}).`));
      if (closed) return;
      stop();
      console.warn(`WebSocket closed unexpectedly: ${e.code} ${e.reason}`);
      handlers.onLost(`Connection closed (${e.code}${e.reason ? `: ${e.reason}` : ""})`);
    });
  });

  ws.addEventListener("message", (event) => {
    if (closed) return;
    if (event.data instanceof ArrayBuffer) return handlers.onAudio(event.data);
    let message: Message;
    try {
      message = JSON.parse(event.data);
    } catch (error) {
      console.error("Error parsing message:", error);
      return;
    }
    options.onMessage(message);
  });

  return {
    opened,
    send,
    sendAudio: (chunk) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(chunk);
    },
    close,
  };
}
