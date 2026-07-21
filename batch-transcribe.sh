#!/bin/zsh
# 批量转写一个文件夹中直接包含的音频/视频文件。
# 用法：./batch-transcribe.sh /完整路径/音频文件夹 [语言代码，默认 zh]
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  print -u2 "用法：$0 音频文件夹路径 [语言代码，默认 zh]"
  exit 64
fi

input_dir="$1"
language="${2:-zh}"
script_dir="${0:A:h}"

if [[ ! -d "$input_dir" ]]; then
  print -u2 "找不到文件夹：$input_dir"
  exit 66
fi

if ! curl --silent --fail --max-time 3 http://127.0.0.1:9000/docs >/dev/null; then
  print -u2 "转写服务尚未就绪。请先在 $script_dir 运行：docker compose up -d"
  exit 69
fi

count=0
while IFS= read -r -d '' audio_file; do
  (( count += 1 ))
  print "[$count] 正在转写：${audio_file:t}"
  "$script_dir/transcribe.sh" "$audio_file" "$language"
done < <(find "$input_dir" -maxdepth 1 -type f \( \
  -iname '*.m4a' -o -iname '*.mp3' -o -iname '*.wav' -o \
  -iname '*.mp4' -o -iname '*.mov' -o -iname '*.aac' -o \
  -iname '*.flac' -o -iname '*.ogg' \) -print0)

if (( count == 0 )); then
  print -u2 "该文件夹没有找到支持的音频或视频文件。"
  exit 65
fi

print "完成：共转写 $count 个文件。"
