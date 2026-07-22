# WhisperLocal Studio

一个可以完全运行在本机的 Whisper 音视频转文字工作台。支持浏览器批量导入、手动开始转录、`small`/`medium` 模型切换、自动音轨选择、自动分段、结果预览、全选下载和 OpenAI 兼容第三方转录 API。

默认服务只监听 `127.0.0.1`。选择“本地 Whisper”时，音视频不会离开电脑；只有主动选择“第三方兼容 API”时，压缩后的音频才会发送到所填写的服务商。

## 功能

- 批量导入 MP3、WAV、M4A、FLAC、OGG、AAC、MP4、MOV
- 文件导入后保持“待开始”，点击按钮才会转录
- 本地 `small`（较快）与 `medium`（较准）模型
- 自动、左、右或混合音轨处理，减少双声道相位抵消导致的空结果
- 输入语言选择，以及 Whisper 原生“翻译成英文”
- TXT 自动分段；同时导出 SRT、VTT、TSV、JSON
- 结果文件复选、全选、批量下载和单文件直接下载
- 使用浏览器本地数据库自动保存任务与结果，刷新后可以恢复
- 查看正文前二次确认，避免结果区域自动展开
- 可接入 OpenAI 兼容的第三方音频转录接口
- 附带 Whisper ASR Webservice `v1.9.1` 源码，可选择本地构建

## 运行环境

- macOS：推荐 [OrbStack](https://orbstack.dev/)；Docker Desktop 也可以
- Windows/Linux：Docker Desktop 或 Docker Engine，并支持 Docker Compose
- 首次启动需要联网拉取容器镜像和 Whisper 模型
- 建议预留数 GB 磁盘空间；首次下载模型可能需要较长时间

先确认容器环境可用：

```bash
docker version
docker compose version
```

成功标志：两条命令都能显示版本信息，并且没有 daemon 未启动错误。

## 快速开始

```bash
git clone https://github.com/iLongFFd/whisperlocal-studio.git
cd whisperlocal-studio
docker compose up -d
```

然后打开：

- 网页工作台：<http://127.0.0.1:9090/>
- Whisper API 文档：<http://127.0.0.1:9000/docs>

查看服务状态：

```bash
docker compose ps
```

成功标志：`local-transcription-web`、`local-transcription-gateway`、`local-whisper-asr` 和 `local-whisper-asr-small` 都显示 `Up` 或 `Running`，网页顶部显示“服务已就绪”。

> 第一次启动时，即使容器已经显示运行，模型仍可能正在下载。请等待网页显示“服务已就绪”后再提交任务。

## 网页使用

1. 打开 <http://127.0.0.1:9090/>。
2. 日常使用建议选择“本地 Whisper”和 `small`；更看重准确率时选 `medium`。
3. 输入语言不确定时使用“自动识别”；识别异常时改成实际语言。
4. 输出语言可保持原语言，或使用 Whisper 原生能力翻译成英文。
5. 选择 TXT、SRT、VTT、TSV 或 JSON 导出格式。
6. 一次选择一个或多个音频、视频文件。此时文件只进入“待开始”列表。
7. 确认设置后点击“开始转录”。批量文件会按顺序处理，避免同时争抢 CPU。
8. 完成后可直接点击文件右侧下载按钮；也可勾选多个文件或点击“全选”，再点击“打包下载”。多个结果会合并到一个 ZIP 压缩包中，一次即可全部下载。
9. 如需阅读正文，点击“查看内容”并再次确认。TXT 会按停顿、标点和长度自动分段。

只勾选一个结果时会直接下载对应格式的文件；勾选两个或更多结果时会下载一个 ZIP，因此不需要开启浏览器的“允许多个文件下载”权限。

任务、待转录源文件和完成结果会保存在当前浏览器的本地数据库中。刷新或重新打开同一地址后会自动恢复；刷新时正在运行的任务会回到“待开始”，需要再次点击开始。第三方 API Key 永远不会保存，刷新后需要重新填写。点击“清空”会同时清除这些本地数据。

“音轨处理”建议保持“自动选择”。程序会检测双声道并优先选择音量更清晰的一侧，避免部分 MP4 左右声道互相抵消。

## 第三方转录 API

选择“第三方兼容 API”后填写：

- 完整转录接口，例如 `https://服务商域名/v1/audio/transcriptions`
- 服务商要求的模型名称
- API Key

API Key 只存在当前网页内存中，通过请求正文交给本机网关，不会写入配置文件、网址或访问日志。音频会先在本机转成 16 kHz 单声道 M4A，再发送给服务商。第三方服务可能收费，并受其文件大小和隐私规则约束。

## 使用仓库内附带的 Whisper 源码构建

快速开始默认拉取上游预构建镜像。若要使用本仓库 `third_party/whisper-asr-webservice` 中附带的 `v1.9.1` 源码自行构建：

```bash
docker compose \
  -f docker-compose.yml \
  -f docker-compose.source.yml \
  up -d --build
```

首次源码构建会下载 Python、FFmpeg 和依赖包，耗时通常明显长于直接拉取镜像。

恢复使用预构建镜像：

```bash
docker compose down
docker compose up -d
```

## 命令行单文件转录（macOS/zsh）

```zsh
./transcribe.sh "/完整路径/会议录音.m4a" zh
```

第二个参数是语言代码，省略时默认为 `zh`。成功后会在原音视频旁生成同名 `.txt` 和 `.srt`。

## 命令行批量转录一个文件夹（macOS/zsh）

```zsh
./batch-transcribe.sh "/完整路径/录音文件夹" zh
```

脚本只处理该文件夹第一层的受支持文件，并在每个源文件旁生成 TXT 与 SRT。

## 日常维护

停止服务：

```bash
docker compose down
```

重新启动：

```bash
docker compose up -d
```

查看日志：

```bash
docker compose logs -f --tail=100
```

更新预构建镜像：

```bash
docker compose pull
docker compose up -d
```

Whisper 模型保存在 Docker 命名卷中，普通的 `docker compose down` 不会删除模型。不要使用 `docker compose down -v`，除非确定要删除模型缓存并重新下载。

## 常见问题

### 打不开网页

运行 `docker compose ps`，确认网页容器正在运行，并访问准确地址 <http://127.0.0.1:9090/>。如果 9090 端口被占用，需要先停止占用该端口的程序或修改端口映射。

### 容器名称冲突

说明电脑上已经存在同名容器，通常来自之前启动的另一份项目。请先在 OrbStack/Docker Desktop 中找到并停止旧的 `local-whisper-*` 与 `local-transcription-*` 容器，再重新运行 `docker compose up -d`。确认没有重要任务运行后再删除旧容器。

### 长时间停在转录中

- 首次使用先等待模型下载完成。
- MacBook Air 建议使用 `small`。
- 批量任务会串行执行，后面的文件显示“排队中”属于正常情况。
- 通过 `docker compose logs -f --tail=100` 查看具体错误。

### MP4 识别为空

保持“音轨处理”为“自动选择”；也可分别尝试“仅左声道”和“仅右声道”。确认视频本身含有人声轨道。

### 刷新后结果消失

新版本会把任务与结果保存在当前浏览器的 IndexedDB 中。请始终使用相同地址 <http://127.0.0.1:9090/>；`127.0.0.1` 与 `localhost` 会被浏览器视为两个不同的存储空间。隐私浏览模式、浏览器主动清理站点数据或磁盘空间不足仍可能删除本地记录，因此重要结果仍建议及时下载。

## 项目结构

```text
.
├── docker-compose.yml             # 快速启动：使用预构建 Whisper 镜像
├── docker-compose.source.yml      # 可选：使用附带源码构建
├── gateway/                       # 音轨处理、本地模型路由、第三方 API 网关
├── web/                           # 浏览器工作台
├── third_party/
│   └── whisper-asr-webservice/    # 上游 v1.9.1 源码及 MIT 许可证
├── transcribe.sh                  # 单文件命令行脚本
└── batch-transcribe.sh            # 文件夹批量脚本
```

## 上游与许可证

本仓库包含 [`ahmetoner/whisper-asr-webservice`](https://github.com/ahmetoner/whisper-asr-webservice) `v1.9.1` 的固定源码副本，上游提交为 `45e7e4eee92ab01f692ac039cea489459b561066`。上游使用 MIT License，原许可证保留在 `third_party/whisper-asr-webservice/LICENCE`。

详细第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。本仓库自行编写部分尚未附加单独的开源许可证。
