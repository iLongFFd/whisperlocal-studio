# Third-party notices

## Whisper ASR Webservice

This repository includes a vendored copy of
[`ahmetoner/whisper-asr-webservice`](https://github.com/ahmetoner/whisper-asr-webservice)
at release `v1.9.1` (upstream commit
`45e7e4eee92ab01f692ac039cea489459b561066`).

The upstream project is distributed under the MIT License. Its original
license is preserved at
`third_party/whisper-asr-webservice/LICENCE`.

The quick-start Docker configuration uses the upstream published image
`onerahmet/openai-whisper-asr-webservice:latest`. The optional source-build
configuration builds the vendored source locally.

Whisper ASR Webservice in turn uses OpenAI Whisper, Faster Whisper, WhisperX,
FFmpeg, and other dependencies under their respective licenses. Refer to the
vendored upstream documentation and dependency metadata for details.
