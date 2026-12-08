"""Bounded PCM streaming, speech endpoint detection and cancellable recognition."""

import asyncio
import io
import json
import os
import time
import wave
from array import array
from collections import deque

import httpx
from agents import BASE
from fastapi import HTTPException
from silero_vad_lite import SileroVAD


async def transcribe(data, language):
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise ValueError("Voice needs a Groq key. You can still type.")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as f:
        f.setparams((1, 2, 16000, 0, "NONE", ""))
        f.writeframes(data)
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(
            BASE + "/audio/transcriptions",
            headers={"Authorization": "Bearer " + key},
            files={"file": ("speech.wav", buf.getvalue(), "audio/wav")},
            data=dict(
                model="whisper-large-v3-turbo",
                language="en" if language == "en" else "hi",
                temperature="0",
            ),
        )
        if not r.is_success:
            raise ValueError(f"Groq speech returned {r.status_code}. Try typing.")
        return r.json()["text"].strip()


async def serve(ws, answer, guard):
    vad = None
    pre = deque(maxlen=10)
    frames = []
    quiet = 0
    language = "en"
    job = partial = None
    cut = False
    emit = ws.send_json

    async def preview(raw, lang):
        try:
            guard()
            await emit(dict(type="partial", text=await transcribe(raw, lang)))
        except Exception:
            pass

    async def run(q, raw, lang, interrupted):
        try:
            metrics = dict(
                input="voice" if raw else "text", interrupted=interrupted, language=lang
            )
            if raw:
                guard()
                await emit(dict(type="stage", name="Transcribing"))
                start = time.perf_counter()
                q = await transcribe(raw, lang)
                metrics["stt_ms"] = round((time.perf_counter() - start) * 1000)
            if not q or len(q) > 1200:
                raise ValueError("Use a short travel question.")
            await emit(dict(type="transcript", text=q))
            await answer(q, lang, metrics, emit)
        except (ValueError, HTTPException) as e:
            await emit(
                dict(
                    type="error",
                    text=str(e)
                    if isinstance(e, HTTPException)
                    or str(e).startswith(("Groq speech", "Voice needs", "Use a short"))
                    else "Could not process this turn. Try again.",
                )
            )
        except Exception:
            await emit(
                dict(type="error", text="Turn failed. Refresh the trip and retry.")
            )

    def cancel():
        for task in (job, partial):
            if task and not task.done():
                task.cancel()

    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            raw = msg.get("bytes")
            if raw is not None:
                if len(raw) != 1024:
                    continue
                if vad is None:
                    vad = SileroVAD(16000)
                prob = vad.process(array("f", (x / 32768 for x in array("h", raw))))
                if not frames:
                    pre.append(raw)
                    if prob < 0.55:
                        continue
                    cut = cut or bool(job and not job.done())
                    cancel()
                    frames = list(pre)
                    pre.clear()
                    quiet = 0
                    await emit(dict(type="speech"))
                else:
                    frames.append(raw)
                quiet = quiet + 1 if prob < 0.32 else 0
                if len(frames) % 110 == 0 and (not partial or partial.done()):
                    partial = asyncio.create_task(preview(b"".join(frames), language))
                if quiet < 18 and len(frames) < 938:
                    continue
                event = {"type": "end"}
            else:
                try:
                    event = json.loads(msg.get("text", ""))
                except ValueError:
                    continue
                if not isinstance(event, dict):
                    continue
            kind = event.get("type")
            if event.get("language") in ("en", "hi", "mix"):
                language = event["language"]
            if kind == "interrupt":
                cut = True
            if kind in ("ask", "end", "stop"):
                cancel()
                if kind == "end" and frames:
                    await emit(dict(type="endpoint", silence=quiet * 32))
                    job = asyncio.create_task(run("", b"".join(frames), language, cut))
                elif kind == "ask":
                    job = asyncio.create_task(
                        run(str(event.get("text", "")).strip(), None, language, cut)
                    )
                cut = False
                frames = []
                pre.clear()
                quiet = 0
                if vad:
                    vad.reset()
    finally:
        cancel()
