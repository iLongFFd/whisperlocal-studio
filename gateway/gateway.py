import asyncio
import math
import os
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import av
import httpx
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import JSONResponse, Response


app = FastAPI(title="Local transcription gateway")
LOCAL_ASR_URLS = {
    "small": os.environ.get("ASR_URL_SMALL", "http://whisper-asr-small:9000/asr"),
    "medium": os.environ.get("ASR_URL_MEDIUM", "http://whisper-asr:9000/asr"),
}
LOCAL_LOCK = asyncio.Lock()


@app.get("/health")
async def health():
    return {"status": "ok"}


def run(command: list[str]) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, capture_output=True, text=True, check=False)


def audio_info(path: str) -> tuple[int, float]:
    try:
        with av.open(path) as container:
            stream = next((item for item in container.streams if item.type == "audio"), None)
            if stream is None:
                raise HTTPException(422, "文件中没有找到音轨。")
            duration = float(stream.duration * stream.time_base) if stream.duration else float(container.duration or 0) / 1_000_000
            return int(stream.codec_context.channels or 1), max(0.0, duration)
    except HTTPException:
        raise
    except av.FFmpegError as error:
        raise HTTPException(422, "无法读取文件中的音轨，请确认视频带有可播放的声音。") from error


def channel_volume(path: str, channel: str) -> float:
    measured = run([
        "ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-t", "30",
        "-i", path, "-map", "0:a:0", "-af",
        f"pan=mono|c0={channel},volumedetect", "-f", "null", "-",
    ])
    match = re.findall(r"mean_volume:\s*(-?(?:inf|\d+(?:\.\d+)?))\s*dB", measured.stderr)
    if not match or match[-1] == "-inf":
        return -math.inf
    return float(match[-1])


def choose_channel(path: str, requested: str, channels: int) -> str:
    if channels < 2:
        return "mono"
    if requested in {"left", "right", "mix"}:
        return requested
    left = channel_volume(path, "FL")
    right = channel_volume(path, "FR")
    return "right" if right > left else "left"


def normalize_audio(source: str, target: str, channel: str, remote: bool) -> None:
    command = [
        "ffmpeg", "-y", "-nostdin", "-hide_banner", "-loglevel", "error",
        "-i", source, "-map", "0:a:0", "-vn",
    ]
    if channel == "left":
        command += ["-af", "pan=mono|c0=FL"]
    elif channel == "right":
        command += ["-af", "pan=mono|c0=FR"]
    else:
        command += ["-ac", "1"]
    if remote:
        command += ["-ar", "16000", "-c:a", "aac", "-b:a", "64k", target]
    else:
        command += ["-ar", "16000", "-c:a", "pcm_s16le", target]
    converted = run(command)
    if converted.returncode != 0:
        detail = converted.stderr.strip().splitlines()[-1] if converted.stderr.strip() else "未知错误"
        raise HTTPException(422, f"音轨转换失败：{detail}")


async def call_local(path: str, params: dict[str, str], model: str) -> httpx.Response:
    if model not in LOCAL_ASR_URLS:
        raise HTTPException(422, "本地模型仅支持 small 或 medium。")
    async with LOCAL_LOCK:
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(3600.0)) as client:
                with open(path, "rb") as audio:
                    return await client.post(
                        LOCAL_ASR_URLS[model],
                        params=params,
                        files={"audio_file": ("audio.wav", audio, "audio/wav")},
                    )
        except httpx.ConnectError as error:
            raise HTTPException(503, f"本地 {model} 模型正在准备，请稍后重试。") from error


async def call_remote(
    path: str,
    api_url: str,
    api_key: str,
    model: str,
    language: str,
) -> httpx.Response:
    parsed = urlparse(api_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise HTTPException(422, "请填写完整的第三方 API 地址（以 http:// 或 https:// 开头）。")
    if not api_key.strip():
        raise HTTPException(422, "第三方模式需要填写 API Key。")
    if not model.strip():
        raise HTTPException(422, "第三方模式需要填写模型名称。")
    fields = {"model": model.strip(), "response_format": "json"}
    if language:
        fields["language"] = language
    headers = {"Authorization": f"Bearer {api_key.strip()}"}
    async with httpx.AsyncClient(timeout=httpx.Timeout(3600.0)) as client:
        with open(path, "rb") as audio:
            return await client.post(
                api_url.strip(),
                headers=headers,
                data=fields,
                files={"file": ("audio.m4a", audio, "audio/mp4")},
            )


def response_payload(upstream: httpx.Response, duration: float, channel: str, backend: str, model: str):
    try:
        payload = upstream.json()
    except ValueError:
        return Response(
            upstream.content,
            status_code=upstream.status_code,
            media_type=upstream.headers.get("content-type"),
        )
    if upstream.status_code >= 400:
        detail = payload.get("error", payload) if isinstance(payload, dict) else payload
        raise HTTPException(upstream.status_code, detail)
    if isinstance(payload, dict):
        text = str(payload.get("text", "")).strip()
        if text and not payload.get("segments"):
            payload["segments"] = [{"id": 1, "start": 0, "end": duration, "text": text}]
        payload["audio_channel_used"] = channel
        payload["backend_used"] = backend
        payload["model_used"] = model
    return JSONResponse(payload, status_code=upstream.status_code)


@app.post("/asr")
async def transcribe(
    request: Request,
    audio_file: UploadFile = File(...),
    backend: str = Form("local"),
    model: str = Form("small"),
    api_url: str = Form(""),
    api_key: str = Form(""),
    audio_channel: str = Query("auto", pattern="^(auto|left|right|mix)$"),
):
    if backend not in {"local", "remote"}:
        raise HTTPException(422, "未知的转录方式。")
    suffix = Path(audio_file.filename or "upload.bin").suffix or ".bin"
    with tempfile.TemporaryDirectory(prefix="local-asr-") as directory:
        source = os.path.join(directory, f"source{suffix}")
        remote = backend == "remote"
        normalized = os.path.join(directory, "audio.m4a" if remote else "audio.wav")
        with open(source, "wb") as output:
            while chunk := await audio_file.read(1024 * 1024):
                output.write(chunk)

        channels, duration = audio_info(source)
        selected = choose_channel(source, audio_channel, channels)
        normalize_audio(source, normalized, selected, remote)

        params = dict(request.query_params)
        params.pop("audio_channel", None)
        if remote:
            upstream = await call_remote(normalized, api_url, api_key, model, params.get("language", ""))
        else:
            upstream = await call_local(normalized, params, model)
        return response_payload(upstream, duration, selected, backend, model)
