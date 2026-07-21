#!/bin/zsh
# 本机 Whisper 转写：用法 ./transcribe.sh /完整路径/录音.m4a [zh]
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  print -u2 "用法：$0 音频文件路径 [语言代码，默认 zh]"
  exit 64
fi

audio_file="$1"
language="${2:-zh}"

if [[ ! -f "$audio_file" ]]; then
  print -u2 "找不到音频文件：$audio_file"
  exit 66
fi

subtitle_file="${audio_file:r}.srt"
text_file="${audio_file:r}.txt"
curl --fail --silent --show-error \
  -X POST "http://127.0.0.1:9000/asr?task=transcribe&language=${language}&output=srt" \
  -H "accept: application/json" \
  -H "Content-Type: multipart/form-data" \
  -F "audio_file=@${audio_file}" > "$subtitle_file"

curl --fail --silent --show-error \
  -X POST "http://127.0.0.1:9000/asr?task=transcribe&language=${language}&output=txt" \
  -H "accept: application/json" \
  -H "Content-Type: multipart/form-data" \
  -F "audio_file=@${audio_file}" > "$text_file"

print "已生成纯文字：$text_file"
print "已生成字幕：$subtitle_file"
