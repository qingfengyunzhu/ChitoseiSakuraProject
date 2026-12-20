# 将 MOSS-Image 三视图工作流移植到 Google Colab

## 0. 先确认会员权益

- 截至 2026-09-22，Google AI 订阅用户可获得 Colab 权益：每月 compute units、更快加速器/更强机器的优先访问；**Google AI Ultra** 才额外包含不间断后台执行和 Premium GPU 访问（[Google Developers Blog](https://developers.googleblog.com/en/colab-is-now-part-of-your-google-ai-plan/)、[Colab FAQ](https://research.google.com/colaboratory/faq.html)）。
- 必须是**付费的 Google AI 计划**；免费试用、仅存储的 Google One 不合资格，权益仅在 Colab 付费服务支持的国家/地区生效。仅开通 Gemini API / AI Studio 付费不等于 Google AI Pro。
- 确认方式：用同一个 Google 账号打开 Colab → 右上角 `连接` 下拉 → `查看资源`，查看 compute units 和套餐；也可在 `Settings → Subscription` 确认。权益按账号自动生效，无需在 Colab 内另行注册。
- 具体 GPU 型号不能保证，按当时库存和套餐分配。优先选 **L4 GPU** 或 **A100 GPU**；只有 T4 时也可试，但 16GB VRAM、老架构和较小系统内存更容易 OOM/变慢。H100 等 Premium GPU 通常属于更高档位/更高套餐，以运行时下拉列表为准。
- 免费档禁止用网页 UI 做内容生成、远程控制等；付费计划且 compute units 余额为正时可解除这些限制。空闲的 GPU 运行时也会消耗 compute units，用完必须 `运行时 → 断开连接并删除运行时`。

## 1. 迁移内容与改动点

本工作流只使用 ComfyUI **核心节点**，不需要额外 MOSS 插件。ComfyUI 需包含 `comfy_extras/nodes_moss_image.py`（本机版本 0.48.2；直接安装官方 main 即可）。

模型共约 13 GB，文件名和目录必须保持：

| 文件 | 目录 | 本机大小 |
|---|---|---:|
| `moss_image_base_int8_convrot.safetensors` | `ComfyUI/models/diffusion_models/` | 5.41 GB |
| `qwen3.5_9b_w4a8_gptq.safetensors` | `ComfyUI/models/text_encoders/` | 7.34 GB |
| `flux2-vae_small.safetensors` | `ComfyUI/models/vae/` | 0.25 GB |

工作流 JSON 使用相对模型名，所以**工作流本身无需修改**。需要上传到 Colab 的三个文件在 `立绘/` 目录：

- `山内潮_三视图_workflow.json`：ComfyUI 网页界面用
- `山内潮_三视图_api.json`：notebook/API 自动生成用
- `山内潮_三视图_prompt.txt`：提示词留档

已生成一键 notebook：`Colab_MOSS三视图.ipynb`（19 个单元格，9 个代码单元格），上传到 Colab 后按顺序运行即可。其他 34 位角色见第 7 节与 `Colab_MOSS三视图_其他人.ipynb`。

## 2. 操作步骤

1. 打开 [Google Colab](https://colab.research.google.com/)，用 Google AI Pro 所在账号登录；`文件 → 上传笔记本`，上传 `Colab_MOSS三视图.ipynb`。
2. `运行时 → 更改运行时类型`：硬件加速器选 **L4 GPU** 或 **A100 GPU**；有 High-RAM 选项则打开。连接后运行第 1 节检查 `!nvidia-smi`、显存、内存、剩余磁盘和 `torch.cuda.is_available()`。
3. 第 2 节挂载 Drive；模型会缓存到 `MyDrive/ComfyUI-MOSS/models/`，输出备份到 `MyDrive/ComfyUI-MOSS/outputs/`。不想用 Drive 就把 `USE_DRIVE = False`。
4. 第 3 节克隆 ComfyUI、安装 `requirements.txt`，并断言 `nodes_moss_image.py` 存在。若打印 CUDA 不可用，先检查运行时类型；仍不行再重启运行时重跑。
5. 第 4 节下载模型：首次从 `Comfy-Org/MOSS-Image` 下载并缓存到 Drive，之后直接从 Drive 复制到本地磁盘。已做文件大小下限检查，中断后可重跑。
6. 第 5 节运行后弹出上传按钮，选择上面的 3 个文件；UI 工作流会复制到 `ComfyUI/user/default/workflows/山内潮_三视图.json`。
7. 第 6 节以后台进程启动 ComfyUI：`--listen 0.0.0.0 --port 8188 --enable-cors-header '*' --output-directory /content/moss/output`，等待 `/system_stats` 可用，再用 `google.colab.kernel.proxyPort(8188)` 打印内置代理地址。
8. 第 7 节直接用 API 提交 `山内潮_三视图_api.json` 并轮询结果：默认 2304×1536、seed `20261215`、34 steps、CFG `3.2`、`er_sde`/`simple`、SLG 第 22 层。图片保存到 `/content/moss/output/` 并自动写到 Drive。
9. 内置代理打不开 ComfyUI UI 时，把第 8 节 `FALLBACK_TUNNEL` 改为 `True`，用 Cloudflare quick tunnel 取临时地址。**该地址是公开的，拿到链接的人都能操作 ComfyUI，不要分享。**
10. 第 9 节备份输出并停止 ComfyUI/隧道，然后手动 `运行时 → 断开连接并删除运行时`。

## 3. 在 ComfyUI UI 中运行

打开第 6 节打印的代理地址，在 Workflow 列表中选择 `山内潮_三视图`，确认三个模型下拉框分别选中上表文件，点击 Queue 即可。工作流内已写入英文提示词、negative prompt、2304×1536、seed、34 steps、CFG 3.2。

- 若 UI 中看不到模型：确认文件名和目录精确一致，刷新浏览器页面。
- 若 UI 工作流加载失败：可能是前端子图版本问题；先用第 7 节 API 方式，或加载 Colab 自带的 `image_moss_image_base_t2i.json` 模板后粘贴 `山内潮_三视图_prompt.txt`。
- 内置代理空白/403：先确认 `curl -s http://127.0.0.1:8188/system_stats` 有返回；启动命令已带 `--enable-cors-header '*'`，仍失败再启用第 8 节 cloudflared。

## 4. 显存、耗时与故障排查

| 现象 | 处理 |
|---|---|
| `CUDA out of memory` | 换 L4/A100；打开 High-RAM；把分辨率降到 1728×1152（约 2M）或 1152×768（16 的倍数）；T4 上避免同时跑其他程序 |
| T4 很慢或算子不支持 | 优先换 L4/A100；T4 只有 16GB VRAM，且 `int8`/`convrot` 混合精度算子在旧架构上可能回退 |
| 首次生成很久没出图 | 首次要加载约 13 GB 权重，看 `/content/moss/comfyui.log`；第二次会快很多 |
| 模型下拉框没有名字 | 检查 `models/diffusion_models`、`models/text_encoders`、`models/vae` 三个目录和文件名 |
| 代理地址打不开 | 先回环 `curl` 验证服务；再换新标签页打开代理地址；最后才用 cloudflared |
| 运行时重启/断开 | 重新按顺序运行；Drive 中已有模型缓存，无需重新下载；输出在 `MyDrive/ComfyUI-MOSS/outputs/` |
| 想提高质量 | L4/A100 上试 `steps=50`、`sampler_name="euler"`、`cfg=3.0`（MOSS-Image 官方推荐设置） |

参考耗时：本机 RTX 4060 8GB 在 1536×1024、30–34 steps 下约 1.5–2.5 分钟/张；Colab L4/A100 预期更快，T4 可能更慢，实际以 `/content/moss/comfyui.log` 和任务用时为准（此项为推断，未在 Colab 实测）。

## 5. 生命周期与注意事项

- `/content` 随运行时会话销毁；模型缓存、工作流和输出都在 Drive 或 notebook 中保留。
- 按 2026-09 官方公告，Google AI Pro 不承诺后台持续执行（该权益属于 Ultra）；生成期间保持浏览器标签页打开，避免空闲超时。
- 用完立即断开并删除运行时，避免 compute units 被空闲 GPU 消耗；不要用多个账号绕过配额。
- Colab 付费权益、GPU 型号和可用性会随地区/库存/时间变化；以 Colab `查看资源` 和运行时下拉为准。

## 6. 本次已完成的检查

- `Colab_MOSS三视图.ipynb`：JSON 结构合法，9 个代码单元格通过 Python 语法解析（IPython `!` 行按 magic 处理）。
- 本地工作流 `山内潮_三视图_workflow.json` 与 `山内潮_三视图_api.json` 已通过 JSON 解析；API 工作流与本机成功运行参数一致。
- 未在真实 Colab 环境中执行 notebook（本机没有你的 Google 账号和 Colab GPU）；首次运行请以单元格输出和日志为准。

## 7. 其他角色批量生成（42 人｜1216 修订版）

已按山内潮同一模板维护全部 **42 位角色**（原 34 位学生中 21 位已按 `1216提示词修改.txt` 更新 + 新增 5 位学生 + 新增 3 位成人教师）的提示词、API 工作流与 UI 工作流，并重新打包为 `colab工作流/其他人三视图_批量.zip`。

- `三视图提示词审核.md`：42 人完整提示词审核稿（学生/教师通用模板、黑瞳修复策略、21 处修改与 8 位新增角色明细）
- `其他人三视图/<角色名>/<角色名>_三视图_prompt.txt`：英文提示词 + negative prompt
- `其他人三视图/<角色名>/<角色名>_三视图_api.json`：notebook 自动提交用；默认 **2304×1536**（3:2，约 3.54M 像素）、seed `20261215`、34 steps、CFG `3.2`、`er_sde`/`simple`、SLG 第 22 层
- `其他人三视图/<角色名>/<角色名>_三视图_workflow.json`：ComfyUI 网页界面用，已写入对应提示词、输出前缀与分辨率（ResolutionSelector：3:2、3.375 MP、倍数 16）
- `其他人三视图/manifest.json`：42 位角色列表、别名、身份（student/teacher）、`status_1216`（unchanged/modified/new）与 `updated_1216` 标记
- `colab工作流/Colab_MOSS三视图_其他人.ipynb`：批量生成 notebook（19 个单元格，9 个代码单元格）；第 2 节默认输出到 `MyDrive/ComfyUI-MOSS/outputs_1216/`（与昨日 `outputs/` 隔离），第 7 节新增 `RUN_MODE`（默认 `"updated_1216"`，仅跑修改 21 人 + 新增 8 人共 29 人；也可设为 `"all"`、`"modified_only"`、`"new_only"` 或通过 `TARGETS` 指定）
- `colab工作流/其他人三视图_批量.zip`：已打包全部 42 人（127 个文件），供 notebook 第 5 节一次上传

### 1216 批次变动清单（29 人）

- **修改的 21 位角色**：神谷远终、上条依濑、柳生绫濑、二阶堂汐、叶山一色、春日阳菜、九部幸子、神奈川彩云、月夜千秋、森暮薯、诸星实、宫崎余座、小岛白白、白夜花子、禾祺弦溯、橘海月、星野美由、空栀子、元岛真理、鹭沢宵、安房晴知
- **新增的 5 位学生**：神代夏歌、白翎优（百原优）、若岛春菜、高台寺晚禾、水无月律子
- **新增的 3 位教师**：霞沢堇、雨宫弦子、鹤见不由美
- **未改动的 13 位角色**：小林美园、雨宫泣歌、樱羽星希、林游野、若叶望实、芥川晴、千星爱空、佐佐木一恋、白石绫音、小川白、夏恋、四宫五月、藤原慧晴

使用方式：上传 `colab工作流/Colab_MOSS三视图_其他人.ipynb` 到 Colab，按前 4 节完成环境与模型准备（如昨日已缓存模型到 Drive，第 4 节会自动从 Drive 复用）；第 5 节上传新的 `colab工作流/其他人三视图_批量.zip`，会自动解压到 `/content/moss/characters/` 并把 42 个 UI 工作流复制到 `ComfyUI/user/default/workflows/`；第 7 节默认 `RUN_MODE = "updated_1216"` 依次生成本次修改和新增的 29 位角色，输出备份到 `MyDrive/ComfyUI-MOSS/outputs_1216/`，不覆盖昨日结果且支持 `SKIP_EXISTING = True` 断点续跑。如需重跑全部 42 人，将 `RUN_MODE` 改为 `"all"` 即可。
