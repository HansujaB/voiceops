import io, os, wave
import httpx
from fastapi import APIRouter, HTTPException, Request

router = APIRouter()


@router.post("/transcribe")
async def transcribe(request: Request):
    audio = bytearray()
    async for chunk in request.stream():
        if len(audio) + len(chunk) > 2_000_000:
            raise HTTPException(413, "Record up to 45 seconds.")
        audio.extend(chunk)
    try:
        with wave.open(io.BytesIO(audio)) as wav:
            if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (
                1,
                2,
                16000,
            ) or not 3200 <= wav.getnframes() <= 736000:
                raise ValueError()
    except (wave.Error, EOFError, ValueError):
        raise HTTPException(422, "Expected mono 16 kHz WAV audio.")
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise HTTPException(503, "Voice needs a Groq key. You can type instead.")
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": "Bearer " + key},
                files={"file": ("speech.wav", bytes(audio), "audio/wav")},
                data={
                    "model": "whisper-large-v3-turbo",
                    "language": "en",
                    "response_format": "verbose_json",
                },
            )
        if response.status_code == 429:
            raise HTTPException(
                429, "Voice quota reached. Type your question or try later."
            )
        response.raise_for_status()
        result = response.json()
        segments = result.get("segments", [])
        text = result["text"].strip()
        if segments and all(s.get("no_speech_prob", 0) > 0.85 for s in segments):
            text = ""
        return {"text": text[:800]}
    except (httpx.HTTPError, KeyError, ValueError):
        raise HTTPException(503, "Transcription unavailable. Try typing instead.")
