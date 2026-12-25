import { useCallback, useEffect, useRef, useState } from "react";

// Auto-clearing string error state.
// Setting a non-empty string starts a timer; setting "" cancels it.
export function useAutoError(ms = 5000): [string, (msg: string) => void] {
  const [error, setErrorRaw] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const setError = useCallback(
    (msg: string) => {
      if (timer.current) clearTimeout(timer.current);
      setErrorRaw(msg);
      if (msg) {
        timer.current = setTimeout(() => setErrorRaw(""), ms);
      }
    },
    [ms],
  );

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return [error, setError];
}

// Auto-clearing message object state (used for ok/error inline notices).
// Success messages clear after 3 s, error messages after 5 s (or the given ms).
export function useAutoMsg(
  ms?: number,
): [{ ok: boolean; text: string } | null, (m: { ok: boolean; text: string } | null) => void] {
  const [msg, setMsgRaw] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const setMsg = useCallback(
    (m: { ok: boolean; text: string } | null) => {
      if (timer.current) clearTimeout(timer.current);
      setMsgRaw(m);
      if (m) {
        const delay = ms ?? (m.ok ? 3000 : 5000);
        timer.current = setTimeout(() => setMsgRaw(null), delay);
      }
    },
    [ms],
  );

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return [msg, setMsg];
}
