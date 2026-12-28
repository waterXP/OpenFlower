# KM 模型能力配置

模型能力文件位于 [apps/api/src/modules/modelDisplayConfig/km](../../apps/api/src/modules/modelDisplayConfig/km)。每个上游模型 ID 对应一个文件。同系列模型复用 [defaults.ts](../../apps/api/src/modules/modelDisplayConfig/km/defaults.ts) 的通道参数，在各自的文件中声明差异。

[模型显示名称](../../apps/api/src/modules/modelDisplayConfig/km/displayNames.ts)以完整上游 ID 为索引，供模型列表、画布和历史作品共用。新增模型时在这里填写简短名称。后台自定义名称优先，旧配置中用模型 ID 填充的名称会自动使用预设。调整名称不会改变请求参数、授权范围或历史记录中的标识。

## 如何配置

1. 将适配好的模型登记到 [统一模型清单](../../apps/api/src/modules/modelDisplayConfig/km/index.ts)。各环境按同一份文件的顺序展示组织已授权、后台已启用且可见的模型。每类的第一个可用模型是默认项。没有后台记录时直接使用文件预设，无需初始化数据库。
2. 进入对应场景的模型展示与能力配置，点击「新增模型配置」，在「KM 能力预设」中选择上游模型。系统会填入 OpenFlower 的模型标识和默认能力。已保存的配置可直接编辑。
3. 管理员可缩小可用范围，例如把 10 张参考图改成 3 张。参考图上限设为 0 后，图片生成器会隐藏上传入口。选择项会与通道允许的值取交集。没有合法选项时沿用预设，隐藏比例或尺寸可使用对应开关。
4. 「恢复模型默认能力」只重置表单中的能力，保存后生效。删除整条记录还会清除显示名称、可见性和启用状态等覆盖值。后台排序只影响本地目录。保存预设时保留现有展示配置。
5. 音频沿用独立目录及语音接口。音色、编码格式和时长限制由对应文件定义，后台记录只覆盖展示及启用状态。

## 通道差异

| 模型 | OpenFlower 中的 KM 配置 |
| --- | --- |
| Seedream 5.0 Pro | 最多 10 张参考图，可选 1K、1.5K、2K，支持 JPEG、PNG 和水印。该通道没有开放图层拆分、透明背景或提示词优化。 |
| GPT Image 2.5 Sunburst、Flare | 最多 10 张参考图，支持质量、比例和尺寸，可选 PNG、JPEG 或 WebP。 |
| GPT Image 2 | 最多 10 张参考图，提供质量、比例和尺寸，网关决定输出格式。 |
| Qwen Image 2.0 | 支持文生图，也可按上传顺序传入 1–3 张参考图，每张最多 10 MB。可选 1K 或 2K 方图、反向提示词、提示词改写和水印。Pro 版本的 KM 预设仍仅开放文生图。 |
| Seedance 2.0 Mini、2.0 Fast、2.0 | 最多 9 张图片、1 段视频和 1 段音频，时长 4–15 秒。Mini 和 Fast 支持 480p、720p，标准版还支持 1080p、4K。 |
| Seedance 2.5、2.5 Flash | 最多 30 张图片、10 段视频和 10 段音频，时长 4–30 秒，支持 720p、1080p。首帧决定画幅。KM 通道不开放草稿、编辑或延长。 |
| DeepSeek Flash、V4 Pro 及其 GA 标识 | 开放工具与思考强度。仅 Flash 开放图片输入。V4 Pro 不会自动切换到其他模型读图。 |
| Claude Opus 4.6、Kimi K3.1 Pro | 均开放图片输入和工具调用。Claude 通过 Messages 接口开启自适应思考。 |

Seedance 2.0 Mini（`doubao-seedance-2-0-mini-260615`）使用上传接口返回的公网链接，2.5 Flash（`doubao-seedance-2-5-flash-261115`）使用 Data URL。两者的时长、分辨率和素材数量选项分别沿用 2.0 Fast 和 2.5 预设。测试环境已验证 4 秒参考图和音视频联合参考任务，Mini 使用 480p，Flash 使用 720p。素材转换只影响上游请求，详见 [KM 接入说明](./km-media.md)。

## 更新依据与验证

- KM Media 的 `packages/shared/src/{image,video,text}-models` 中，先核对 `models` 下同 ID 的文件，再看它引用的协议实现。初次对照版本为 `2f66b99e`。优先采用当前网关的参数限制。
- `qwen-image-2.0` 按[千问图像编辑 API](https://help.aliyun.com/zh/model-studio/qwen-image-edit-api) 构造请求。在 `input.messages[0].content` 中依次放入参考图，最后放一条文字指令。可以用「图1」「图2」「图3」指代参考图。模型可能改变图中元素或排列顺序。
- 对话还参考了 [DeepSeek 模型与上下文](https://api-docs.deepseek.com/quick_start/pricing)、[DeepSeek 思考模式](https://api-docs.deepseek.com/guides/thinking_mode) 和 [Claude Opus 4.6](https://platform.claude.com/docs/en/models/opus-4-6/overview)。对话文件中的回复长度是 OpenFlower 的应用预算。上游模型上限和实际网关限制可能不同。
- 新增模型时在 [index.ts](../../apps/api/src/modules/modelDisplayConfig/km/index.ts) 注册场景、上游 ID 和本地标识。新协议还需相应的请求适配和响应解析。未知对话模型沿用现有目录逻辑，未知图片和视频协议不自动开放。
- [接口测试](../../apps/api/src/modules/auth/km-capabilities.spec.ts) 覆盖能力合并、授权边界、参考图上限、内网图片和模拟网关请求。[生成器和画布测试](../../apps/web/tests/latestImageModels.spec.ts) 验证输入及提交参数。
