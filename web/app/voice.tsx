import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";

function wav(parts: Float32Array[]) {
  const n = parts.reduce((s, p) => s + p.length, 0),
    buffer = new ArrayBuffer(44 + n * 2),
    v = new DataView(buffer);
  const str = (i: number, s: string) =>
    Array.from(s).forEach((c, j) => v.setUint8(i + j, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  let i = 44;
  for (const p of parts)
    for (const x of p) {
      v.setInt16(i, Math.max(-1, Math.min(1, x)) * 32767, true);
      i += 2;
    }
  return buffer;
}
export function Voice({
  submit,
  interrupt,
  answer,
  automatic,
  allowed = true,
}: {
  submit: (q: string) => void;
  interrupt: () => void;
  answer?: string;
  automatic: boolean;
  allowed?: boolean;
}) {
  const [status, set] = useState(""),
    [live, show] = useState(""),
    [listening, listen] = useState(false),
    [talking, talk] = useState(false);
  const [handsFree, enable] = useState(false);
  const monitoring = useRef(false);
  const run = useRef(0),
    release = useRef(() => {}),
    end = useRef(() => {}),
    speech = useRef(0);
  function quiet() {
    speech.current++;
    window.speechSynthesis?.cancel();
    talk(false);
  }
  function cancel() {
    monitoring.current = false;
    run.current++;
    release.current();
    listen(false);
    set("");
    show("");
    quiet();
  }
  function speak(text: string) {
    quiet();
    const id = speech.current;
    if (!window.speechSynthesis) {
      set("Playback is unavailable in this browser.");
      return;
    }
    const lines = text.split("\n").filter(Boolean);
    talk(true);
    function next() {
      if (id !== speech.current) return;
      const line = lines.shift();
      if (!line) {
        talk(false);
        return;
      }
      const u = new SpeechSynthesisUtterance(line);
      u.lang = "en-US";
      u.onend = next;
      u.onerror = () => {
        if (id === speech.current) {
          talk(false);
          set("Playback stopped. Check your browser voice settings.");
        }
      };
      window.speechSynthesis.speak(u);
    }
    next();
  }
  useEffect(
    () => () => {
      run.current++;
      release.current();
      speech.current++;
      window.speechSynthesis?.cancel();
    },
    [],
  );
  useEffect(() => {
    if (answer && automatic) speak(answer);
    else quiet();
  }, [answer, automatic]);
  useEffect(() => {
    if (talking && handsFree && !monitoring.current) void start(true);
    if ((!talking || !handsFree) && monitoring.current) {
      monitoring.current = false;
      run.current++;
      release.current();
      listen(false);
      set("");
    }
  }, [talking, handsFree]);
  async function start(monitor = false) {
    if (monitor) {
      monitoring.current = true;
      run.current++;
      release.current();
    } else {
      cancel();
      interrupt();
    }
    const id = run.current;
    set("Opening microphone…");
    let ctx: AudioContext | undefined,
      media: MediaStream | undefined,
      node: AudioWorkletNode | undefined,
      timer = 0;
    const close = () => {
      clearTimeout(timer);
      if (node) {
        node.port.onmessage = null;
        node.disconnect();
      }
      media?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== "closed") void ctx.close();
    };
    const controller = new AbortController();
    release.current = () => {
      close();
      controller.abort();
    };
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (run.current !== id) {
        close();
        return;
      }
      ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.audioWorklet.addModule("/capture.js");
      await ctx.resume();
      if (run.current !== id) {
        close();
        return;
      }
      node = new AudioWorkletNode(ctx, "voice-capture");
      ctx.createMediaStreamSource(media).connect(node);
      node.connect(ctx.destination);
      const parts: Float32Array[] = [];
      let count = 0,
        last = 0,
        next = 64000,
        pending = false,
        done = false;
      async function transcribe(final: boolean) {
        if (final) {
          if (done) return;
          done = true;
          close();
          listen(false);
          set("Transcribing…");
        }
        pending = true;
        try {
          if (!last) throw Error("No speech detected. Try again.");
          const r = await fetch("/api/transcribe", {
            method: "POST",
            headers: { "Content-Type": "audio/wav" },
            body: wav(parts),
            signal: controller.signal,
          });
          const data = await r.json();
          if (id !== run.current || (!final && done)) return;
          if (!r.ok) throw Error(data.detail || "Transcription failed.");
          if (final) {
            if (!data.text) throw Error("No speech detected. Try again.");
            show("");
            set("");
            submit(data.text);
          } else show(data.text);
        } catch (e) {
          if (final && id === run.current)
            set(e instanceof Error ? e.message : "Voice unavailable.");
        } finally {
          pending = false;
        }
      }
      end.current = () => void transcribe(true);
      node.port.onmessage = ({ data: p }: { data: Float32Array }) => {
        if (done || id !== run.current) return;
        parts.push(p);
        count += p.length;
        if (monitoring.current) {
          if (count > 8000) {
            count -= parts.shift()!.length;
          }
          if (p.reduce((s, x) => s + x * x, 0) / p.length < 0.002) return;
          monitoring.current = false;
          quiet();
          interrupt();
          listen(true);
          set("Listening · Pause to submit");
        }
        if (p.reduce((s, x) => s + x * x, 0) / p.length > 0.00032) last = count;
        if ((last && count - last > 22000) || count >= 720000) {
          end.current();
          return;
        }
        if (last && count >= next && !pending) {
          next = count + 96000;
          void transcribe(false);
        }
      };
      timer = window.setTimeout(
        () => (monitoring.current ? cancel() : end.current()),
        monitor ? 120000 : 45000,
      );
      listen(!monitor);
      set(
        monitor
          ? "Microphone on · Speak to interrupt"
          : "Listening · Pause to submit",
      );
    } catch {
      close();
      if (id === run.current)
        set("Microphone unavailable. Allow access on localhost or type below.");
    }
  }
  return (
    <div className="voice">
      <div className="tools">
        {allowed && (
          <button
            className="primary"
            onClick={listening ? () => end.current() : () => start()}
          >
            {listening ? <Square size={16} /> : <Mic size={17} />}
            {listening ? "Finish" : talking ? "Interrupt & ask" : "Speak"}
          </button>
        )}
        {answer && (
          <button onClick={() => (talking ? quiet() : speak(answer))}>
            <Volume2 size={16} />
            {talking ? "Stop audio" : "Read aloud"}
          </button>
        )}
        {status && <button onClick={cancel}>Dismiss</button>}
      </div>
      <div role="status">
        {status}
        {live && <p>{live}</p>}
      </div>
      {allowed && (
        <small>
          Audio goes to Groq while listening. Tap Speak to interrupt.
        </small>
      )}
      {allowed && (
        <label className="hands">
          <input
            type="checkbox"
            checked={handsFree}
            onChange={(e) => enable(e.target.checked)}
          />
          Listen for interruptions during playback
        </label>
      )}
    </div>
  );
}
