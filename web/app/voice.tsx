import { useEffect, useRef, useState } from "react";
export async function api(path: string, body?: unknown) {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await r.json();
  if (!r.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Check your input and try again.",
    );
  return data;
}
export function useVoice(id: string, lang: string, onCall: (v: any) => void) {
  const socket = useRef<WebSocket | null>(null),
    mic = useRef<AudioContext | null>(null),
    stream = useRef<MediaStream | null>(null),
    start = useRef(0),
    language = useRef(lang),
    speak = useRef(true),
    callback = useRef(onCall);
  language.current = lang;
  callback.current = onCall;
  const [listening, setListening] = useState(false),
    [talking, setTalking] = useState(false),
    [stage, setStage] = useState(""),
    [partial, setPartial] = useState(""),
    [error, setError] = useState(""),
    [sound, setSound] = useState(true),
    [ready, setReady] = useState(false),
    [level, setLevel] = useState(0);
  function send(data: object) {
    if (socket.current?.readyState === 1)
      socket.current.send(
        JSON.stringify({ ...data, language: language.current }),
      );
  }
  function silence(interrupt = false) {
    if (interrupt && window.speechSynthesis?.speaking)
      send({ type: "interrupt" });
    window.speechSynthesis?.cancel();
    setTalking(false);
  }
  function closeMic() {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    mic.current?.close();
    mic.current = null;
    setListening(false);
    setLevel(0);
  }
  function play(r: any, measure = false) {
    if (!window.speechSynthesis) return;
    silence();
    const u = new SpeechSynthesisUtterance(r.answer);
    u.lang = r.language === "en" ? "en-IN" : "hi-IN";
    const elapsed = () => Math.round(performance.now() - start.current);
    u.onstart = () => {
      setTalking(true);
      if (measure)
        api("calls/" + id + "/playback/" + r.id + "?ms=" + elapsed(), {})
          .then(callback.current)
          .catch(() => {});
    };
    u.onend = () => setTalking(false);
    u.onerror = () => setTalking(false);
    speechSynthesis.speak(u);
  }
  useEffect(() => {
    send({ type: "language" });
  }, [lang]);
  useEffect(() => {
    if (!id) return;
    let disposed = false,
      timer: ReturnType<typeof setTimeout>;
    function connect() {
      const ws = new WebSocket(
        "ws://" + location.hostname + ":8000/listen/" + id,
      );
      socket.current = ws;
      ws.onopen = () => {
        setReady(true);
        send({ type: "language" });
      };
      ws.onclose = () => {
        if (disposed) return;
        closeMic();
        setReady(false);
        setStage("");
        setPartial("");
        timer = setTimeout(connect, 1800);
      };
      ws.onmessage = (e) => {
        if (disposed) return;
        const m = JSON.parse(e.data);
        switch (m.type) {
          case "speech":
            silence(true);
            setStage("Listening");
            setPartial("");
            setError("");
            break;
          case "endpoint":
            start.current = performance.now() - m.silence;
            break;
          case "stage":
            setStage(m.name);
            break;
          case "partial":
          case "transcript":
            setPartial(m.text);
            break;
          case "error":
            setStage("");
            setPartial("");
            setError(m.text);
            break;
          case "result":
            callback.current(m.call);
            setStage("");
            setPartial("");
            if (speak.current) play(m.call.turns.at(-1), true);
            break;
        }
      };
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      socket.current?.close();
      closeMic();
      silence();
      setStage("");
      setPartial("");
      setError("");
      setReady(false);
    };
  }, [id]);
  async function toggle() {
    if (mic.current) {
      closeMic();
      if (stage === "Listening") send({ type: "end" });
      return;
    }
    try {
      setError("");
      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });
      stream.current = media;
      const ctx = new AudioContext({ sampleRate: 16000 });
      mic.current = ctx;
      await ctx.audioWorklet.addModule("/capture.js");
      await ctx.resume();
      const node = new AudioWorkletNode(ctx, "voice-capture");
      let buf = new Int16Array(512),
        n = 0,
        peak = 0;
      node.port.onmessage = (e) => {
        for (const x of e.data) {
          peak = Math.max(peak, Math.abs(x));
          buf[n++] = Math.max(-32768, Math.min(32767, x * 32768));
          if (n === 512) {
            if (socket.current?.readyState === 1)
              socket.current.send(buf.buffer);
            setLevel(Math.min(1, peak * 6));
            peak = 0;
            n = 0;
          }
        }
      };
      ctx.createMediaStreamSource(media).connect(node);
      node.connect(ctx.destination);
      setListening(true);
    } catch {
      closeMic();
      setError("Allow microphone access on localhost or type a question.");
    }
  }
  return {
    ready,
    listening,
    talking,
    stage,
    partial,
    error,
    sound,
    level,
    toggle,
    play,
    mute() {
      speak.current = !speak.current;
      setSound(speak.current);
      silence();
    },
    stop() {
      silence(true);
      send({ type: "stop" });
      setStage("");
      setPartial("");
    },
    ask(text: string) {
      silence(true);
      start.current = performance.now();
      setError("");
      setPartial(text);
      setStage("Routing");
      send({ type: "ask", text });
    },
  };
}
